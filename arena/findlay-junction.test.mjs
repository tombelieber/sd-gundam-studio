import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { junctionGrade, nearJunction, atPlantation, plantationBend } from './findlay-junction.mjs'
import { findlayRows, treadAt } from './findlay-grade.mjs'
import { peakGrade } from './peak-grade.mjs'
import { peakWays } from './peak-ways.mjs'
import { groundAt } from './map.mjs'
import { railPose } from './tram-motion.mjs'

test('Plantation Road junction height, handoff and unchanged rail foundations',()=>{
  assert.equal(plantationBend.length,4)
  for (const [x,z,y] of [[-303.010,448.721,72.31414],[-300.597,450.947,72.893]]) {
    assert.ok(Math.abs(junctionGrade(x,z)-y)<.01)
    assert.ok(nearJunction({x,z,y:peakGrade(x,z)}))
    assert.equal(groundAt(x,z,0),peakGrade(x,z))
    assert.equal(groundAt(x,z,0,{peakHomes:true}),peakGrade(x,z))
    assert.equal(groundAt(x,z,0,{peak:true}),Math.max(junctionGrade(x,z),treadAt(x,z)))
  }
  assert.equal(nearJunction({x:-303.01,z:448.721,y:82}),false)
  assert.equal(nearJunction(null),false)
  assert.equal(atPlantation(-300.18,450.71,1.03),true)
  assert.equal(atPlantation(-320,450,2),false)
  const pose={}
  for (let s=17;s<=50;s+=.13) {
    railPose(0,s,pose)
    for (let i=-31;i<=31;i++) {
      const x=pose.x+pose.rx*i/25,z=pose.z+pose.rz*i/25
      assert.equal(junctionGrade(x,z),peakGrade(x,z))
    }
  }
})

test('Rendered street and service marks stay supported by the local terrain',()=>{
  const mesh=peakWays(),g=mesh.geometry,v=g.attributes.position,marker=g.attributes.findlay,ix=g.index.array
  let found=0
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i],b=ix[i+1],c=ix[i+2]
    if(marker.getZ(a)!==4||marker.getZ(b)!==4||marker.getZ(c)!==4) continue
    const x=(v.getX(a)+v.getX(b)+v.getX(c))/3,z=(v.getZ(a)+v.getZ(b)+v.getZ(c))/3
    const dy=(v.getY(a)+v.getY(b)+v.getY(c))/3-junctionGrade(x,z)
    assert.ok(dy>=.018&&dy<=.047,'support '+[i,x,z,dy])
    found++
  }
  assert.ok(found>1300&&found<5400,"bend count " + found)
  const ray=new T.Raycaster(), down=new T.Vector3(0,-1,0)
  for(let k=1;k<plantationBend.length;k++){
    const [x,z]=plantationBend[k-1],[bx,bz]=plantationBend[k]
    const l=Math.hypot(bx-x,bz-z)
    let low
    for(let j=1;j<=20;j++) {
      const u=x+(bx-x)*j/21,v=z+(bz-z)*j/21,y=junctionGrade(u,v)
      if(j>1) assert.ok(Math.abs(y-low)<.27*l/21)
      low=y
      ray.set(new T.Vector3(u,y+.45,v),down)
      const top=ray.intersectObject(mesh,false)[0]
      assert.ok(top&&top.point.y>=y+.019&&top.point.y<=y+.165)
    }
  }
  assert.ok(Math.abs(findlayRows().at(-1).y-junctionGrade(...plantationBend[1]))<.065)
  mesh.traverse(m=>{m.geometry?.dispose();m.material?.dispose()})
})
