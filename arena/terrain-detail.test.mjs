import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {terrain} from './terrain.mjs'
import {relief,terrainHeight,summitMasts} from './terrain-height.mjs'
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

test('Peak transmitters stay within collision envelopes and clear sloped ground',()=>{
  const scene=new T.Scene(), system=terrain(scene)
  try {
    const mesh=scene.getObjectByName('Peak transmitters')
    assert.ok(mesh?.castShadow && mesh.receiveShadow)
    assert.equal(summitMasts.length,3)
    const {geometry}=mesh, pos=geometry.attributes.position
    const tris=(geometry.index?.count??pos.count)/3
    assert.ok(tris>0 && tris<6200)
    const floors=summitMasts.map(m=>terrainHeight(m.x,m.z)), deckTop=summitMasts.map(()=>-Infinity)
    for(let i=0;i<pos.count;i++) {
      const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))
      let inside=false
      for(let k=0;k<summitMasts.length;k++) {
        const m=summitMasts[k], dx=x-m.x, dz=z-m.z
        if(Math.abs(dx)<=m.w && Math.abs(dz)<=m.d && y<=m.h+1e-4) inside=true
        if(y<floors[k]+1.3) {
          const r=Math.hypot(dx,dz)
          if(r>=1.299 && r<=1.541 && y>deckTop[k]) deckTop[k]=y
        }
      }
      assert.ok(inside)
    }
    summitMasts.forEach((m,k)=>{
      for(let s=0;s<24;s++) {
        const a=s*Math.PI/12
        assert.ok(deckTop[k]>=terrainHeight(m.x+Math.cos(a)*1.45,m.z+Math.sin(a)*1.45)+.03)
      }
    })
  } finally { system.dispose() }
})
