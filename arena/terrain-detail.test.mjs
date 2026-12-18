import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {terrain} from './terrain.mjs'
import {relief} from './terrain-height.mjs'
import {nearBuildings} from './skyline-collision.mjs'
import {isLand} from './shore.mjs'

test('Western island crests span the free-flight horizon outside the two terrain grids',()=>{
  const scene=new T.Scene(), system=terrain(scene)
  const islands=scene.getObjectByName('Outlying islands and New Territories').geometry
  const positions=islands.attributes.position
  const {width,depth}=relief[1]
  const west=new Float32Array(19)
  for(let i=0;i<positions.count;i++) {
    const x=positions.getX(i),y=positions.getY(i),z=positions.getZ(i)
    assert.ok(Math.abs(x)>=width || Math.abs(z)>=depth)
    const bearing=Math.atan2(x-185,24-z)
    const k=Math.floor((bearing+1.6)*35)
    if(k>=0&&k<west.length) west[k]=Math.max(west[k],y)
  }
  assert.ok(west.every(h=>h>18))
  assert.ok(islands.index.count/3<20000)
  const port=scene.getObjectByName('Stonecutters Bridge and Kwai Tsing terminals')
  port.computeBoundingBox()
  assert.ok(port.boundingBox.max.z < -440) // northern flight boundary
  const matrix=new T.Matrix4(), center=new T.Vector3()
  for(let i=0;i<port.count;i++) {
    port.getMatrixAt(i,matrix)
    center.setFromMatrixPosition(matrix)
    if(center.y<3) assert.ok(isLand(center.x,center.z))
  }
  system.dispose()
})

test('Ridge foliage leaves building footprints clear and scales down on low quality',()=>{
  const scene=new T.Scene(), system=terrain(scene)
  const canopy=scene.getObjectByName('Peak canopy').geometry
  const c=canopy.attributes.crown
  for(let i=0;i<c.count;i++) {
    assert.equal(nearBuildings(c.getX(i),c.getZ(i),c.getW(i)*.63).length,0)
  }
  system.setQuality(0)
  assert.ok(canopy.instanceCount>0 && canopy.instanceCount<c.count)
  system.setQuality(2)
  assert.equal(canopy.instanceCount,c.count)
  system.dispose()
})
