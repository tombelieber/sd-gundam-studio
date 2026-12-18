import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {terrainHeight,relief} from './terrain-height.mjs'
import {peakGrade} from './peak-grade.mjs'
import {terrain} from './terrain.mjs'
import {isLand} from './shore.mjs'

test('Harbour and low-lying districts stay flat while both ranges remain present',()=>{
  for(const [x,z] of [[0,0],[533,0],[-149,126],[-129,-274],[146,241]]) {
    assert.equal(terrainHeight(x,z),-1)
  }
  assert.ok(terrainHeight(-436,332)>100)
  assert.ok(terrainHeight(410,-1350)>65)
  assert.equal(terrainHeight(3000,0),-1)
  for(let x=-560;x<=560;x+=2) for(let z=-440;z<=440;z+=2) {
    const y=terrainHeight(x,z)
    assert.ok(y>=-1 && y<125)
    if (!isLand(x,z)) assert.equal(y,-1)
  }
})

test('Nested terrain grids meet across their four edges',()=>{
  const {width,depth}=relief[0]
  for (const sign of [-1,1]) {
    for (let x=-width; x<=width; ++x) {
      assert.ok(Math.abs(terrainHeight(x,sign*depth)-terrainHeight(x,sign*(depth+.00001)))<.001)
    }
    for (let z=-depth; z<=depth; ++z) {
      assert.ok(Math.abs(terrainHeight(sign*width,z)-terrainHeight(sign*(width+.00001),z))<.001)
    }
  }
})

test('The playable mesh is wound upward and flight samples exactly match triangle interiors',()=>{
  const scene=new T.Scene(), system=terrain(scene)
  const g=scene.getObjectByName('Victoria Harbour foothills').geometry
  const v=g.attributes.position, ix=g.index.array
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3()
  assert.ok(ix.length>10000)
  const ordinary = g.drawRange.count
  assert.equal(g.drawRange.start,0)
  assert.equal(ix.length - ordinary, 40 * 52 * 6)
  system.surveyPeak(true)
  assert.equal(g.drawRange.start, 10 * 13 * 6)
  assert.equal(g.drawRange.start + g.drawRange.count, ix.length)
  system.surveyPeak(false)
  assert.deepEqual(g.drawRange, {start:0, count:ordinary})
  for(let i=0;i<ix.length;i+=3) {
    a.fromBufferAttribute(v,ix[i])
    b.fromBufferAttribute(v,ix[i+1])
    c.fromBufferAttribute(v,ix[i+2])
    assert.ok((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z)>0)
    const x=.2*a.x+.3*b.x+.5*c.x, z=.2*a.z+.3*b.z+.5*c.z
    const height = i < ordinary ? terrainHeight : peakGrade
    assert.ok(Math.abs(height(x,z)-(.2*a.y+.3*b.y+.5*c.y))<.00001)
  }
  system.update(17,.02,new T.PerspectiveCamera(),{wet:1,night:.5})
  system.dispose()
  assert.equal(scene.children.length,0)
})
