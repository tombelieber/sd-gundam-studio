import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three'
import { skyline } from './skyline.mjs'
import { surveyDistrictOf } from './survey-registry.mjs'
import { sites } from './skyline-sites.mjs'
import { Batch, stride } from './skyline-mesh.mjs'
import { buildingLayout } from './skyline-structure-layout.mjs'
import { closeFacades, closeRoof } from './skyline-structure-near.mjs'
import { closeStructures } from './skyline-structure.mjs'
import { finish as f } from './skyline-structure-style.mjs'

function inside(x,z,ring) {
  let hit=false
  for (let i=0,j=ring.length-1; i<ring.length; j=i++) {
    const a=ring[i], b=ring[j]
    if ((a.y>z)!==(b.y>z) && x<a.x+(b.x-a.x)*(z-a.y)/(b.y-a.y)) hit=!hit
  }
  return hit
}

test('stepped shells preserve every surveyed base coordinate and absolute roof',()=>{
  let stepped=0
  for (const site of sites) {
    const {base,upper,roof}=buildingLayout(site)
    const {x,z,lot}=site
    assert.equal(base.ring.length,(lot.length-5)/2)
    for (let i=0; i<base.ring.length; ++i) {
      assert.equal(base.ring[i].x,x+lot[5+2*i]/10)
      assert.equal(base.ring[i].y,z+lot[6+2*i]/10)
    }
    assert.equal((upper??base).high,site.h)
    if (!upper) continue
    stepped++
    assert.equal(base.high,upper.low)
    assert.ok(upper.low>site.ground+2.2 && upper.high>upper.low)
    for (const p of roof) assert.ok(inside(p.x,p.y,base.ring))
  }
  assert.ok(stepped>400)
})

test('close rooftop and apartment sections have solid returns, fans, rails and water tanks',()=>{
  const site=sites.find(s=>s.x===-151.3 && s.z===177.1)
  const layout=buildingLayout(site)
  const batch=new Batch()
  closeRoof(batch,layout,site.ground)
  closeFacades(batch,layout,layout.base,site.ground)
  if (layout.upper) closeFacades(batch,layout,layout.upper,site.ground)
  const styles=new Set()
  let up=0,down=0
  assert.equal(batch.size/stride*1.5,batch.indices.length)
  for (let i=0; i<batch.size; i+=stride) {
    const p=batch.points
    assert.ok(Math.abs(Math.hypot(p[i+3],p[i+4],p[i+5])-1)<1e-5)
    assert.ok(p[i+8]>0 && p[i+9]>0)
    if (p[i+4]>.9) up++
    if (p[i+4]<-.9) down++
    styles.add(p[i+10])
  }
  assert.ok(up>100 && down>100)
  for (const code of [f.fan,f.condenser,f.reservoir,f.louvre,f.brass,f.solar]) {
    assert.ok(styles.has(code))
  }
})

test('a single close mesh follows flight, respects quality budgets and frees its buffer',()=>{
  const group=new Group(), material=new MeshBasicMaterial(), camera=new PerspectiveCamera()
  const close=closeStructures(group,material)
  camera.position.set(-148.9,22,171.4)
  const settle=q=>{for(let i=0;i<60;++i)close.update(camera,q)}
  settle(2)
  assert.equal(group.children.length,1)
  const mesh=group.children[0]
  assert.equal(mesh.userData.noReflection,true)
  const geometry=mesh.geometry
  const data=geometry.attributes.position.data
  const initial=data.version
  camera.rotateY(Math.PI)
  close.update(camera,2)
  assert.equal(data.version,initial)
  assert.ok(data.array.byteLength+geometry.index.array.byteLength<9e6)
  for (const [q,limit] of [[2,65536],[1,28672],[0,9216]]) {
    settle(q)
    const triangles=geometry.drawRange.count/3
    assert.ok(triangles>0 && triangles<=limit)
    assert.equal(geometry.drawRange.count%6,0)
    assert.equal(group.children.length,1)
    assert.equal(group.children[0].geometry,geometry)
  }
  // Simulate the renderer consuming updated ranges during a lateral pass.
  // Reordering walls by distance must not upload the entire buffer.
  let changed=0, full=0
  settle(2)
  for (let frame=0; frame<12; ++frame) {
    data.clearUpdateRanges()
    camera.position.x-=2.7
    settle(2)
    const range=geometry.drawRange.count
    assert.ok(range<=geometry.index.count)
    changed+=data.updateRanges.reduce((n,r)=>n+r.count,0)
    full+=range/6*4*stride
  }
  assert.ok(changed>0 && changed<full*.8)
  camera.position.set(0,8,0)
  settle(0)
  assert.equal(mesh.visible,false)
  assert.equal(geometry.drawRange.count,0)
  let released=false
  geometry.addEventListener('dispose',()=>{ released=true })
  close.dispose()
  assert.ok(released)
  assert.equal(group.children.length,0)
  material.dispose()
})

test('survey replacement retires only matching roofs and near walls after a successful load',()=>{
  const candidates=sites.filter(s=>surveyDistrictOf(s.lot)===1 && s.h-s.ground>6)
  assert.ok(candidates.length>0)
  const site=candidates[0]
  const group=new Group(), material=new MeshBasicMaterial(), camera=new PerspectiveCamera()
  const close=closeStructures(group,material,[site])
  camera.position.set(site.x+2,site.h+2,site.z)
  const settle=()=>{for(let i=0;i<24;++i)close.update(camera,2)}
  settle()
  const mesh=group.children[0]
  assert.ok(mesh.visible)
  close.onReady(0)
  close.onReady(9999)
  settle()
  assert.ok(mesh.visible)
  close.onReady(1)
  assert.equal(mesh.visible,false)
  camera.position.z+=3
  settle()
  assert.equal(mesh.geometry.drawRange.count,0)
  close.dispose()
  material.dispose()

  const scene=new Scene(), city=skyline(scene)
  const blocks=scene.children[0].children.filter(m=>m.userData.surveyDistrict!==undefined)
  const assigned=blocks.filter(m=>m.userData.surveyDistrict===1)
  const unrelated=blocks.filter(m=>m.userData.surveyDistrict===0 && !m.userData.noReflection)
  assert.ok(assigned.length && unrelated.length)
  city.update(0,0,camera,{})
  assert.ok(assigned.some(m=>m.visible))
  city.onReady(1)
  city.onReady(1)
  city.update(1,.016,camera,{})
  assert.ok(assigned.every(m=>!m.visible))
  assert.ok(unrelated.every(m=>m.visible))
  const shells=unrelated.map(m=>m.geometry)
  const districtRoofs=blocks.filter(m=>m.userData.surveyDistrict===0 && m.userData.noReflection)
  const roofCost=q=>{
    city.setQuality(q)
    city.update(2,.016,camera,{})
    return districtRoofs.reduce((n,m)=>n+m.geometry.drawRange.count,0)
  }
  camera.position.set(0,10,0)
  const high=roofCost(2), low=roofCost(0)
  assert.ok(low<high)
  assert.ok(shells.every(geometry=>geometry.drawRange.count===Infinity))
  city.dispose()
})
