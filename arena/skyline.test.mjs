import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene } from 'three'
import { landmarks } from './landmarks.mjs'
import { summitMasts } from './terrain-height.mjs'
import { sites } from './skyline-sites.mjs'
import { buildings, nearBuildings } from './skyline-collision.mjs'
import { floorAt, blocked } from './map.mjs'
import { skyline } from './skyline.mjs'

test('Victoria Harbour flight and weapons share the surveyed towers and transmission masts', () => {
  assert.ok(sites.length > 10000)
  assert.equal(sites.filter(s => s.lot[4] === -1).length, 7)
  for (const tower of [...landmarks,...summitMasts]) {
    const {x,z,h} = tower
    assert.ok(nearBuildings(x,z,0).some(box=>box===tower || box.landmark===tower))
    // The Bank's two aerials are offset from the centre of the podium.
    const tips=tower.key==='bank' ? [[-103.64,261.33],[-100.55,262.22]] : [[x,z]]
    for(const [u,v] of tips) {
      assert.ok(floorAt(u,v) >= h)
      assert.ok(blocked({x:u,z:v,y:h+1},{x:u,z:v,y:h-.1}))
    }
  }
  for (const { x,z,w,d,h } of buildings) {
    assert.ok(w > 0 && d > 0 && Number.isFinite(h))
    assert.ok(Math.abs(x) - w/2 > 48 || Math.abs(z) - d/2 > 64)
  }
})

test('the gap between the two Bank aerials is open above their shared roof',()=>{
  const x=-102.1,z=261.77
  assert.ok(!blocked({x,z,y:74},{x,z,y:64}))
  assert.equal(floorAt(x,z),63.2)
  assert.ok(blocked({x,z,y:64},{x,z,y:62}))
  assert.ok(!blocked({x:-101.58,z:259.90,y:74},{x:-101.58,z:259.90,y:65}))
})

test('grid queries match an exhaustive collision pass, even at tile boundaries', () => {
  for (const [x,z,r] of [[24,-228,12],[-150,130,30],[-114.2,200,.5],[0,0,48],[120,240,0]]) {
    const hits = nearBuildings(x,z,r)
    const expected = buildings.filter(b =>
      Math.abs(b.x-x) <= r+b.w/2 && Math.abs(b.z-z) <= r+b.d/2)
    assert.equal(hits.length,expected.length)
    assert.deepEqual(new Set(hits),new Set(expected))
  }
})

test('building geometry has finite bounds and releases its scene on teardown', () => {
  const scene = new Scene()
  const city = skyline(scene)
  const camera = new PerspectiveCamera()
  city.update(0,0,camera,{cloud:.5,night:.4})
  const group = scene.children[0]
  const { uniforms } = group.children.find(m=>m.material.uniforms?.district).material
  const atlas = uniforms.district.value
  const {width,height,data} = atlas.image
  assert.equal(data.byteLength,width*height*4)
  assert.ok(data.byteLength < 400000)
  // The district west of ICC can see its crown. A reflection cast from
  // ICC itself must never see that same roof across the harbour.
  const icc = landmarks.find(tower=>tower.key==='icc')
  const peak = Math.round(icc.h*2)
  const hasICC = row => {
    for (let column=0; column<width; column++) {
      if (data[4*(row*width+column)]===peak) return true
    }
    return false
  }
  assert.ok(height>83)
  assert.ok(hasICC(13))
  assert.ok(!hasICC(83))
  let hits = 0
  for (let k=0; k<data.length; k+=4) {
    if (!data[k+1]) continue
    hits++
    assert.ok(data[k] > 0)
  }
  // The panorama includes open sea and a distinct skyline for each district.
  assert.ok(hits > width*height*.5 && hits < width*height*.95)
  assert.notDeepEqual(data.slice(0,width*4),data.slice(width*4,width*8))
  const visible = () => group.children.filter(m=>m.visible).length
  const detailed = visible()
  const before=group.children.map(m=>m.visible)
  city.clip(camera)
  assert.ok(visible()<detailed)
  group.children.forEach((mesh,i)=>{
    if(!mesh.frustumCulled) assert.equal(mesh.visible,before[i])
  })
  city.restore()
  assert.deepEqual(group.children.map(m=>m.visible),before)
  city.setQuality(0)
  city.update(1,.016,camera,{night:1})
  assert.ok(visible() < detailed)
  assert.equal(uniforms.detailLevel.value,0)
  assert.equal(uniforms.climate.value.y,1)
  assert.equal(uniforms.district.value,atlas)
  // Late arrivals and round restarts see the same windows as other pilots.
  assert.equal(uniforms.programmeTime.value,1)
  city.update(2,.016,camera,{night:1},{time:176})
  assert.equal(uniforms.programmeTime.value,176)
  city.update(3,.016,camera,{night:1},{time:0})
  assert.equal(uniforms.programmeTime.value,0)
  let disposed = false
  atlas.addEventListener('dispose',()=>{ disposed = true })
  let triangles = 0
  scene.traverse(mesh => {
    if (!mesh.isMesh) return
    mesh.geometry.computeBoundingSphere()
    assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius))
    const { attributes, index } = mesh.geometry
    const pos = attributes.position
    if (attributes.finish) {
      // Packed walls and fan caps must share an in-bounds, upward roof winding.
      for (let i=0; i<index.count; i+=3) {
        const a=index.array[i], b=index.array[i+1], c=index.array[i+2]
        assert.ok(a<pos.count && b<pos.count && c<pos.count)
        if (attributes.normal.getY(a)<=0) continue
        const dx=pos.getX(b)-pos.getX(a), dz=pos.getZ(b)-pos.getZ(a)
        const ex=pos.getX(c)-pos.getX(a), ez=pos.getZ(c)-pos.getZ(a)
        assert.ok(dz*ex-dx*ez>=-.001)
      }
    }
    triangles += index.count / 3
  })
  // Static districts plus at most one close-range stream (65,536 triangles).
  assert.ok(triangles > 100000 && triangles < 580000)
  city.dispose()
  assert.ok(disposed)
  assert.equal(scene.children.length,0)
})

test('coarseMobile q<=1 trims rooftop props & Close architecture while preserving 0.68 HK/West Kowloon buildings and covered-survey culling', () => {
  const scene = new Scene()
  const city = skyline(scene, { coarseMobile: true })
  const group = scene.children[0]
  const camera = new PerspectiveCamera(54, 844 / 390, 0.14, 3500)

  // Simulate applyMobileSceneLod at MOBILE_SKYLINE_SHELL_RATIO = 0.68
  const shells = []
  const plants = []
  for (const m of group.children) {
    if (!m.isMesh || !m.geometry?.index) continue
    if (m.userData.noReflection) {
      m.visible = false
      m.userData.mobileOrigVis = true
      if (m.userData.surveyDistrict !== undefined) plants.push(m)
      continue
    }
    if (m.userData.surveyDistrict === undefined) continue
    const full = m.geometry.index.count
    m.userData.mobileFullDrawCount = full
    m.geometry.setDrawRange(0, Math.max(3, Math.floor((full * 0.68) / 3) * 3))
    shells.push(m)
  }

  city.setQuality(1)
  assert.equal(city.uniforms.mobileCompact.value, 1)

  camera.position.set(0, 30, -300)
  camera.lookAt(0, 15, 200)
  camera.updateMatrixWorld(true)
  city.update(1, 0.016, camera, { cloud: 0, night: 0 })
  city.clip(camera)

  // Rooftop plant & Close architecture must stay hidden on compact mobile (0 leaked prop tris)
  assert.equal(plants.some(m => m.visible), false, 'compact mobile must never re-enable rooftop plant props via setRoofRange')
  const closeArch = group.children.find(c => c.name === 'Close architecture')
  assert.ok(!closeArch || !closeArch.visible, 'compact mobile must not spawn visible Close architecture micro-trim')

  // All HK / West Kowloon / Central buildings within 540u retain full 0.68 ratio; distant >540u tiles use silhouette LOD
  let visibleShellTris = 0
  let farTrimmed = 0
  for (const m of shells) {
    const d = m.geometry.boundingBox.distanceToPoint(camera.position)
    const full = m.userData.mobileFullDrawCount
    const expected68 = Math.max(3, Math.floor((full * 0.68) / 3) * 3)
    if (d <= 540) {
      assert.equal(m.geometry.drawRange.count, expected68, `near tile (d=${d.toFixed(1)}) must keep full 0.68 ratio`)
    } else if (full >= 300) {
      assert.ok(m.geometry.drawRange.count <= expected68)
      if (m.geometry.drawRange.count < expected68) farTrimmed++
    }
    if (m.visible) visibleShellTris += m.geometry.drawRange.count / 3
  }
  assert.ok(farTrimmed > 0, 'expected distant >540u outer tiles to apply silhouette LOD')
  assert.ok(visibleShellTris < 120000, `expected bounded Kowloon Clash visible skyline tris < 120K, got ${Math.round(visibleShellTris)}`)
  city.restore()

  // Covered survey district stays culled across clip/restore and onReady(id, false) restores shells without leaking plant
  city.onReady(2, true)
  const d2Shells = shells.filter(m => m.userData.surveyDistrict === 2)
  const d2Plants = plants.filter(m => m.userData.surveyDistrict === 2)
  assert.ok(d2Shells.length > 0)
  assert.equal(d2Shells.every(m => !m.visible), true)
  city.clip(camera)
  city.restore()
  assert.equal(d2Shells.every(m => !m.visible), true, 'restore() must never unhide covered survey district')
  city.onReady(2, false)
  assert.equal(d2Shells.every(m => m.visible), true, 'leaving survey district restores building shells')
  assert.equal(d2Plants.every(m => !m.visible), true, 'leaving survey district on compact mobile must keep plant hidden')

  // Switching back to q=2 disables mobileCompact and restores saved drawRange
  city.setQuality(2)
  assert.equal(city.uniforms.mobileCompact.value, 0)
  city.update(2, 0.016, camera, { cloud: 0, night: 0 })
  for (const m of shells) {
    const expected68 = Math.max(3, Math.floor((m.userData.mobileFullDrawCount * 0.68) / 3) * 3)
    assert.equal(m.geometry.drawRange.count, expected68, 'leaving compact mobile restores pre-LOD drawRange')
  }
  city.dispose()
})
