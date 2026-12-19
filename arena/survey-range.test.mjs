import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, BufferGeometry, Mesh, OrthographicCamera, PerspectiveCamera } from 'three'
import { pageSize, surveyPages } from './survey-pages.mjs'
import { limitDistrictDraw } from './survey-range.mjs'

function district() {
  const positions=new Uint16Array(6*4)
  for(const [i,x] of [0,32768,65535,49152].entries()) {
    positions.set([x,32768,32768,65000,65000,65000],i*6)
  }
  const index=new Uint32Array(16*pageSize+3)
  index.fill(1,3*pageSize,4*pageSize)
  index.fill(1,8*pageSize,9*pageSize)
  index.fill(2,9*pageSize,16*pageSize)
  index.fill(3,16*pageSize)
  const geometry=new BufferGeometry()
  geometry.setIndex(new BufferAttribute(index,1))
  geometry.userData.surveyPages=surveyPages(positions,index)
  const mesh=new Mesh(geometry)
  mesh.scale.setScalar(100)
  mesh.position.set(12,0,-20)
  mesh.updateMatrixWorld()
  limitDistrictDraw(mesh)
  return mesh
}

test('district clipping keeps every visible index, including gaps and the last partial page, using separate shadow and colour views',()=>{
  const mesh=district(),g=mesh.geometry,index=g.index
  const main=new PerspectiveCamera(35,1,.1,60)
  main.position.set(62,50,52)
  main.updateMatrixWorld()
  const sun=new OrthographicCamera(-7,7,7,-7,1,100)
  sun.position.set(87,50,70)
  sun.updateMatrixWorld()
  mesh.onBeforeShadow(null,mesh,main,sun)
  assert.deepEqual(g.drawRange,{start:16*pageSize,count:3})
  mesh.onAfterShadow()
  assert.deepEqual(g.drawRange,{start:0,count:Infinity})
  mesh.onBeforeRender(null,null,main)
  assert.deepEqual(g.drawRange,{start:3*pageSize,count:6*pageSize})
  mesh.onAfterRender()
  assert.equal(g.index,index)
  assert.deepEqual(g.drawRange,{start:0,count:Infinity})
  main.position.x=150
  main.updateMatrixWorld()
  mesh.onBeforeRender(null,null,main)
  assert.equal(g.drawRange.count,0)
  mesh.onAfterRender()
  assert.deepEqual(g.drawRange,{start:0,count:Infinity})
})

test('district pages bound the entire triangle and retain the unmodified draw for tiny or incomplete buffers',()=>{
  const p=new Uint16Array([1,2,3,0,0,0,65535,123,28,1,1,1])
  const indices=new Uint16Array(16*pageSize)
  indices[pageSize-1]=1
  const bounds=surveyPages(p,indices)
  assert.deepEqual(Array.from(bounds.subarray(0,6)),[1,2,3,65535,123,28])
  assert.equal(surveyPages(p,indices.subarray(0,6)),undefined)
  indices[0]=42
  assert.equal(surveyPages(p,indices),undefined)
  const small=new Mesh(new BufferGeometry())
  const before=small.onBeforeRender
  limitDistrictDraw(small)
  assert.equal(small.onBeforeRender,before)
})
