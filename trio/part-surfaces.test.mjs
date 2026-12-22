import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {inspection,surfaces} from './surfaces.js'

function joint(parent,name){
  const o=new T.Object3D()
  o.name=name
  parent.add(o)
  return o
}
function tile(x,indexed=true,material='Paint'){
  let g=new T.PlaneGeometry(.6,.6)
  if(!indexed)g=g.toNonIndexed()
  const mesh=new T.Mesh(g,new T.MeshStandardMaterial({name:material}))
  mesh.position.x=x
  return mesh
}
function solid(parent,id,plate,...children){
  const holder=children.length===1?children[0]:new T.Group().add(...children)
  holder.name=id.replaceAll('.','')
  holder.userData={name:id,plate}
  parent.add(holder)
  return holder
}
function build(model){
  const paint=new T.MeshBasicMaterial()
  const meshes=surfaces(model,paint)
  const app=inspection(meshes)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,10)
  function pick(x){
    camera.position.set(x,0,4)
    camera.updateMatrixWorld(true)
    return app.pick(camera,0,0)?.id
  }
  return {model,paint,meshes,app,pick,camera}
}
function shared(mode='indexed'){
  const model=new T.Group(),pivot=joint(model,'Unit')
  // The two latches deliberately share a face. Position matching would
  // resolve both to the first node. The guide follows the opposite side.
  const indexed=mode!=='plain'
  solid(pivot,'Latch.L','K',tile(0,indexed),tile(0,indexed,'Light effect'),tile(1,mode==='indexed','Gold'))
  solid(pivot,'Latch.R','K',tile(0,indexed))
  solid(pivot,'GuideL','K',tile(2,indexed))
  return build(model)
}

for(const mode of ['indexed','plain','mixed'])test('exact coincident and disjoint part selection, '+mode,()=>{
  const {app,meshes,pick,paint}=shared(mode)
  assert.equal(meshes.length,1)
  const [mesh]=meshes,g=mesh.geometry,original=g.index,range={...g.drawRange}
  const originalData=original?.array.slice()
  assert.equal(mesh.material,paint)
  assert.equal(!original,mode==='plain')
  assert.deepEqual(app.solids.map(p=>[p.id,p.tris]),[['Latch.L',4],['Latch.R',2],['GuideL',2]])
  assert.equal(app.solids[0].label,'Latch L')
  assert.equal(app.opposite('Latch.L').id,'Latch.R')
  assert.equal(app.opposite('GuideL'),null)
  assert.equal(pick(1),'Latch.L')
  assert.equal(pick(2),'GuideL')

  app.show('K',false,'L')
  const left=g.index
  assert.notEqual(left,original)
  assert.equal(left.count,18)
  assert.equal(pick(0),'Latch.L')
  assert.equal(pick(2),'GuideL')
  assert.equal(app.show('K',false,'R'),1)
  assert.deepEqual(g.drawRange,{start:12,count:6})
  assert.equal(g.index,original)
  assert.equal(pick(0),'Latch.R')
  assert.equal(pick(1),undefined)
  app.show('K',false,'L')
  assert.equal(g.index,left)
  app.show('K',false,'','GuideL')
  assert.deepEqual(g.drawRange,{start:18,count:6})
  assert.equal(pick(2),'GuideL')
  assert.equal(pick(0),undefined)
  assert.ok(app.bounds().min.x>1.6)
  assert.ok(app.bounds('Latch.R').max.x<.31)

  for(const args of [['K',false,'R','GuideL'],['A'],[null,false,'','missing'],['K',false,'bad']]){
    assert.equal(app.show(...args),0)
    assert.deepEqual(app.list(...args),[])
    assert.equal(pick(0),undefined)
    assert.ok(app.bounds().isEmpty())
  }
  assert.equal(app.show(null),1)
  assert.equal(g.index,original)
  assert.deepEqual(g.drawRange,range)
  assert.deepEqual(g.index?.array,originalData)
  assert.equal(g.groups.length,0)
})

test('left-mounted subassemblies and both arms use the loadout side',()=>{
  const model=new T.Group(),left=joint(model,'ElbowL'),right=joint(model,'ElbowR')
  const shield=joint(left,'Shield'),jaw=joint(shield,'JawR')
  solid(shield,'ShieldFrame','N',tile(0))
  solid(jaw,'JawTipR','L',tile(0))
  solid(right,'HandR','F',tile(-1))
  solid(joint(model,'Chest'),'SpareL','N',tile(1))
  const {app}=build(model)
  assert.deepEqual(app.list('NL',true,'L').map(p=>p.id).sort(),['JawTipR','ShieldFrame'])
  assert.equal(app.show('N',true,'R'),0)
  assert.equal(app.show('NF',true,'R'),1)
  assert.ok(app.visible(right,'F'))
  assert.ok(!app.visible(left,'F'))
  assert.equal(app.show('NL',true,'L'),2)
  assert.ok(app.visible('JawR','L'))
  assert.ok(!app.visible('JawR','N'))
  assert.ok(!app.visible('Chest'))
})

test('joint masks select both paired pod plates without exposing other pods',()=>{
  const model=new T.Group()
  for(let i=0;i<4;i++){
    const pod=joint(joint(model,i%2?'DiscR':'DiscL'),'Pod'+i)
    solid(pod,'Assembly'+i,'J',tile(0))
    if(i<2)solid(pod,'SpikeArray'+i,'O',tile(1))
  }
  const {app}=build(model),mask=['Pod0','Pod1']
  assert.equal(app.show('JO',false,'',null,mask),4)
  assert.equal(app.list('JO',false,'',null,mask).length,4)
  assert.equal(app.show('JO',false,'R',null,mask),2)
  assert.ok(app.visible('Pod1','O')&&app.visible('Pod1','J'))
  assert.ok(!app.visible('Pod0')&&!app.visible('Pod3'))
  assert.equal(app.opposite('SpikeArray0').id,'SpikeArray1')
  assert.equal(app.show('JO'),6)
})

test('mounting follows the mesh, excludes the outline from picking and restores original buffers',()=>{
  const {app,model,meshes,pick}=shared(),[mesh]=meshes
  const original=mesh.geometry.index
  app.show('K',false,'L')
  assert.equal(app.show(null,true,'R','GuideL',[]),1)
  assert.equal(mesh.geometry.index,original)
  const [line]=mesh.children
  assert.ok(line.isLineSegments&&line.geometry.attributes.position.count>0)
  assert.equal(line.material.depthWrite,false)
  assert.equal(line.material.allowOverride,false)
  assert.equal(pick(1),'Latch.L')
  assert.equal(pick(2),'GuideL')
  assert.ok(app.bounds().min.x<0)
  app.separate(1)
  model.updateMatrixWorld(true)
  assert.ok(app.bounds('GuideL').min.x>2.7)
  let disposed=0
  line.geometry.addEventListener('dispose',()=>disposed++)
  line.material.addEventListener('dispose',()=>disposed++)
  app.show(null)
  assert.equal(disposed,2)
  assert.equal(mesh.children.length,0)
})

test('smooth solids keep a visible outline and instances never share selection',()=>{
  const model=new T.Group(),jointA=joint(model,'Unit')
  solid(jointA,'Bearing','I',new T.Mesh(new T.SphereGeometry(.3,40,32),new T.MeshStandardMaterial()))
  const a=build(model),b=shared()
  a.app.show(null,false,'','Bearing')
  assert.ok(a.meshes[0].children[0].geometry.attributes.position.count>0)
  assert.equal(b.meshes[0].children.length,0)
  assert.equal(b.app.visible(jointA),false)
  a.app.show('Z')
  assert.equal(a.pick(0),undefined)
  assert.equal(b.pick(1),'Latch.L')
})

test('picking respects ancestor visibility, camera layers, clipping and viewport',()=>{
  const {app,meshes,model,pick,camera}=shared()
  assert.equal(pick(1),'Latch.L')
  model.visible=false
  assert.equal(pick(1),undefined)
  model.visible=true
  meshes[0].layers.set(2)
  assert.equal(pick(1),undefined)
  camera.layers.set(2)
  assert.equal(pick(1),'Latch.L')
  camera.far=2
  camera.updateProjectionMatrix()
  assert.equal(pick(1),undefined)
  assert.equal(app.pick(camera,-1.1,0),null)
  assert.equal(app.pick(camera,NaN,0),null)
})

test('exploding one mixed pivot is rigid per solid, reversible, cached and pickable',()=>{
  const {app,meshes,pick}=shared('mixed')
  const [mesh]=meshes,g=mesh.geometry
  const xyz=g.attributes.position,original=xyz.array.slice(),box=g.boundingBox,sphere=g.boundingSphere
  app.show('K',false,'L')
  const index=g.index
  const before=app.bounds().clone()
  app.separate(.5)
  const half=g.attributes.position,version=half.version,positions=half.array.slice()
  assert.notEqual(xyz,half)
  assert.equal(g.index,index)
  assert.ok(app.bounds().max.x>before.max.x)
  const moved=app.bounds('GuideL').getCenter(new T.Vector3())
  assert.equal(pick(moved.x),'GuideL')
  const latch=app.bounds('Latch.L').getSize(new T.Vector3())
  assert.ok(Math.abs(latch.x-1.6)<1e-5)
  app.separate(.5)
  assert.equal(half.version,version)
  app.separate(1)
  assert.equal(g.attributes.position,half)
  assert.ok(app.bounds('GuideL').getCenter(new T.Vector3()).x>moved.x)
  app.separate(.5)
  assert.deepEqual(half.array,positions)
  app.separate(0)
  assert.equal(g.attributes.position,xyz)
  assert.deepEqual(xyz.array,original)
  assert.equal(g.boundingBox,box)
  assert.equal(g.boundingSphere,sphere)
  assert.ok(app.bounds().equals(before))
  app.separate(1)
  app.show('K',false,'R')
  app.separate(1)
  assert.equal(g.attributes.position,xyz)
  app.show('K',false,'','GuideL')
  app.separate(1)
  assert.equal(g.attributes.position,xyz)
  app.show('K',false,'L')
  app.separate(1)
  assert.equal(g.attributes.position,half)
  app.show(null)
  assert.equal(g.attributes.position,xyz)
  assert.deepEqual(xyz.array,original)
})

test('concentric covers come apart along the thin axis of their mounting',()=>{
  const model=new T.Group(),unit=joint(model,'Unit')
  solid(unit,'Outer','B',tile(0))
  solid(unit,'Inner','B',tile(0))
  const {app}=build(model)
  app.show('B')
  app.separate(1)
  const outer=app.bounds('Outer').clone()
  assert.ok(outer.max.z<app.bounds('Inner').min.z)
  app.separate(0)
  assert.ok(app.bounds('Outer').clone().equals(app.bounds('Inner')))
})
