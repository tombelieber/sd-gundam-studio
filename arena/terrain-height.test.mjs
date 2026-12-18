import { junctionGrade } from './findlay-junction.mjs'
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
  const rocks = scene.getObjectByName('Jointed volcanic outcrops').geometry
  const full = rocks.index.count
  assert.equal(g.drawRange.start,0)
  assert.ok(ix.length - ordinary > 40 * 52 * 6)
  system.surveyPeak(true)
  assert.equal(g.drawRange.start, (10 * 13 + 4 * 3) * 6)
  assert.equal(g.drawRange.start + g.drawRange.count, ix.length)
  assert.ok(rocks.drawRange.count < full)
  system.surveyPeak(false)
  assert.deepEqual(rocks.drawRange, {start:0,count:full})
  assert.deepEqual(g.drawRange, {start:0, count:ordinary})
  const tr = (x, z) => [(x + 340.106) * 0.99584 + (z - 439.97874) * 0.0908, -(x + 340.106) * 0.0908 + (z - 439.97874) * 0.99584]
  const frac = p => Math.abs(p.x - Math.round(p.x)) > 1e-6 || Math.abs(p.z - Math.round(p.z)) > 1e-6
  const inBox = (t, r, e) => t >= -0.15 - e && t <= 8.55 + e && r >= -0.397 - e && r <= 0.397 + e
  let bendArea = 0, suppArea = 0, walls = 0, lowered = false
  for (let i = 0; i < ix.length; i += 3) {
    a.fromBufferAttribute(v, ix[i])
    b.fromBufferAttribute(v, ix[i + 1])
    c.fromBufferAttribute(v, ix[i + 2])
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)
    const bx = 0.2 * a.x + 0.3 * b.x + 0.5 * c.x
    const by = 0.2 * a.y + 0.3 * b.y + 0.5 * c.y
    const bz = 0.2 * a.z + 0.3 * b.z + 0.5 * c.z
    if (i < ordinary) {
      if (!(ny > 0)) assert.fail('ordinary winding ' + i)
      if (!(Math.abs(by - terrainHeight(bx, bz)) <= 1e-5)) assert.fail('ordinary height ' + i)
      continue
    }
    if (bx >= -312 && bx <= -296 && bz >= 444 && bz <= 456) {
      bendArea += ny * 0.5
      assert.equal(ny, .25, 'Plantation Road ground winding and resolution')
      assert.ok(Math.abs(by - junctionGrade(bx,bz)) <= 1e-5, 'Plantation Road barycenter ' + i)
      for (const p of [a,b,c]) {
        assert.ok(Math.abs(p.y - junctionGrade(p.x,p.z)) <= 1e-5, 'Plantation Road vertex ' + i)
        if (p.x === -312 || p.x === -296 || p.z === 444 || p.z === 456) {
          assert.equal(junctionGrade(p.x,p.z), terrainHeight(p.x,p.z))
        }
      }
      continue
    }
    suppArea += ny * 0.5
    const pts = [a, b, c]
    const uv = pts.map(p => tr(p.x, p.z))
    if (ny === 0) {
      const nx = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y)
      const nz = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      const [nu, nl] = [nx * 0.99584 + nz * 0.0908, -nx * 0.0908 + nz * 0.99584]
      const on = (k, val, s) => uv.every(q => Math.abs(q[k] - val) <= 4e-5) && s > 0
      assert.ok(uv.every(([t, r]) => inBox(t, r, 4e-5)) && (on(0, -0.15, nu) || on(0, 8.55, -nu) || on(1, -0.397, nl) || on(1, 0.397, -nl)), 'wall align ' + i)
      pts.forEach((p, k) => {
        const g = peakGrade(p.x, p.z)
        assert.ok(Math.abs(p.y - g) <= 4e-5 || Math.abs(p.y - Math.min(g, 77.26 - 0.095 * uv[k][0])) <= 4e-5, 'wall height ' + i)
      })
      walls++
      continue
    }
    assert.ok(ny > 0, 'supplemental winding ' + i)
    if (inBox((uv[0][0] + uv[1][0] + uv[2][0]) / 3, (uv[0][1] + uv[1][1] + uv[2][1]) / 3, 0)) {
      pts.forEach((p, k) => assert.ok(inBox(uv[k][0], uv[k][1], 4e-5) && Math.abs(p.y - Math.min(peakGrade(p.x, p.z), 77.26 - 0.095 * uv[k][0])) <= 4e-5, 'recess ' + i))
      const bg = peakGrade(bx, bz)
      if (Math.abs(by - Math.min(bg, 77.26 - 0.095 * (0.2 * uv[0][0] + 0.3 * uv[1][0] + 0.5 * uv[2][0]))) <= 4e-5 && bg - by > 4e-5) lowered = true
    } else {
      pts.forEach(p => assert.ok(Math.abs(p.y - peakGrade(p.x, p.z)) <= (frac(p) ? 4e-5 : 1e-5), 'exterior vertex ' + i))
      assert.ok(Math.abs(by - peakGrade(bx, bz)) <= (pts.some(frac) ? 4e-5 : 1e-5), 'exterior barycenter ' + i)
    }
  }
  assert.equal(bendArea, 192, 'four by three bed cells')
  assert.ok(Math.abs(suppArea - 2080) <= 1e-4, 'supplemental area')
  assert.ok(walls >= 8 && lowered, 'recess walls/lowered')
  system.update(17,.02,new T.PerspectiveCamera(),{wet:1,night:.5})
  system.dispose()
  assert.equal(scene.children.length,0)
})
