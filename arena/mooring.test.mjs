import assert from 'node:assert/strict'
import test from 'node:test'
import { Color, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { boats } from './boats.mjs'
import { hulls, lanes } from './boats-routes.mjs'
import { berths, overlaps, vesselSizes } from './mooring-sites.mjs'
import { isLand } from './shore.mjs'
import { bridgeAt } from './roads-bridges.mjs'
import { seaLevel } from './water-height.mjs'
import { mooredBoatChunkId, mooredBoatHp } from './static-props.mjs'

const sites=berths()
const storm={windX:13,windZ:-6,rain:1,night:1}

test('mooring envelopes clear each other, shoreline, breakwater and the two entrance channels',()=>{
  assert.deepEqual(berths(),sites)
  assert.ok(sites.length>=200)
  assert.deepEqual(new Set(sites.map(p=>p.type)),new Set(Object.keys(vesselSizes)))
  for(const [i,p] of sites.entries()){
    for(let j=0;j<i;j++)assert.equal(overlaps(p,sites[j]),false)
    for(const u of [-p.width,0,p.width])for(const v of [-p.length,0,p.length]){
      const x=p.x+u*p.c+v*p.s, z=p.z-u*p.s+v*p.c
      assert.equal(isLand(x,z),false)
      assert.equal(bridgeAt(x,z,.3),-Infinity)
      assert.ok(x>343.6&&z>92.25)
      // Keep more than the full submerged toe of the rubble mound clear.
      assert.ok((x-340.42)*.2745+(z-116.31)*.9615>4)
      assert.ok(x<431||x>434||z>95.5)
    }
  }
})

test('even independently retimed harbour traffic cannot enter the moorings',()=>{
  const p={}
  for(const lane of lanes){
    const {length,beam}=hulls[lane.type]
    const radius=Math.hypot(length,beam)/2+1.5
    for(let i=0;i<lane.period;i++){
      lane.sample(i,p)
      if(p.x+radius<343||p.z+radius<92)continue
      for(const site of sites){
        assert.ok(Math.hypot(p.x-site.x,p.z-site.z)>radius+Math.hypot(site.width,site.length))
      }
    }
  }
})

function setup(){
  const scene=new Scene(),camera=new PerspectiveCamera(56,16/9,.14,3500),model=boats(scene)
  const shelter=scene.getObjectByName('Causeway Bay Typhoon Shelter')
  function view(t,x,y,z,tx,tz){
    camera.position.set(x,y,z)
    camera.lookAt(tx,-3,tz)
    model.update(t,1/60,camera,storm)
  }
  return {model,shelter,scene,view}
}

test('all craft and distant silhouettes fit their clearances with wind and wave rotation',()=>{
  const {model,shelter,view}=setup()
  view(1,397,66,110,397,130)
  for(const type of Object.keys(vesselSizes)){
    const p=sites.find(p=>p.type===type)
    view(19,p.x,-.5,p.z+4,p.x,p.z)
    const m=shelter.getObjectByName('Moored • '+type)
    assert.ok(m?.visible)
    const before=m.instanceMatrix.array.slice(0,m.count*16)
    view(20,p.x,-.5,p.z+4,p.x,p.z)
    assert.notDeepEqual(m.instanceMatrix.array.slice(0,m.count*16),before)
    if(type!=='dinghy')assert.ok(shelter.getObjectByName('Moored • '+type+' • distant'))
  }
  for(const mesh of shelter.children){
    const {attributes,index}=mesh.geometry
    for(const att of Object.values(attributes)){
      assert.equal(att.count,attributes.position.count)
      assert.ok(att.array.every(Number.isFinite))
    }
    assert.ok(index.array.every(i=>i<attributes.position.count))
    if(!mesh.isInstancedMesh)continue
    assert.ok(mesh.count<=mesh.instanceMatrix.count)
    assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
    const type=mesh.name.split(' • ')[1],[length,width]=vesselSizes[type]
    const g=attributes.position.array
    for(let i=0;i<g.length;i+=3){
      const x=Math.abs(g[i]), y=Math.abs(g[i+1]), z=Math.abs(g[i+2])
      // Upper bounds for instantaneous Euler yaw, roll, pitch in floatAt.
      const side=x+.088*y, fore=z+.115*(y+.088*x)
      assert.ok((side+.019*fore-width/2)*.227<=.18,type+' beam')
      assert.ok((fore+.019*side-length/2)*.227<=.16,type+' length')
    }
  }
  model.dispose()
  assert.equal(shelter.children.length,0)
})

test('the shelter stays dormant over the arena and caps detailed batches across quality tiers',()=>{
  const {model,shelter,view,scene}=setup()
  view(1,0,15,0,395,130)
  assert.equal(shelter.visible,false)
  assert.equal(shelter.children.length,0)
  for(const quality of [0,1,2]){
    model.setQuality(quality)
    view(1,356,0,154,373,145)
    assert.equal(shelter.visible,true)
    const active=shelter.children.filter(m=>m.visible)
    const near=active.filter(m=>m.isInstancedMesh&&!m.name.includes('distant')&&!m.name.includes('dinghy'))
    const count=near.reduce((sum,m)=>sum+m.count,0)
    assert.ok(count>0&&count<=4+quality*7)
    assert.ok(active.length<=19)
    const triangles=active.reduce((n,m)=>n+m.geometry.index.count/3*(m.count??1),0)
    assert.ok(triangles<160000)
  }
  view(2,0,15,0,395,130)
  assert.equal(shelter.visible,false)
  model.dispose()
  assert.equal(scene.children.length,0)
})

test('moored typhoon shelter boats sink, char, omit when sunk, and respawn on berth when repaired',()=>{
  const scene=new Scene(), camera=new PerspectiveCamera(56,16/9,.14,3500), model=boats(scene)
  const shelter=scene.getObjectByName('Causeway Bay Typhoon Shelter')
  const berthIndex=0, p=sites[berthIndex], id=mooredBoatChunkId(berthIndex), hp=mooredBoatHp(p.type)
  const mat=new Matrix4(), pos=new Vector3(), color=new Color()
  function findBoat(){
    for(const suffix of ['',' • distant']){
      const m=shelter.getObjectByName('Moored • '+p.type+suffix)
      if(!m?.isInstancedMesh||!m.visible)continue
      for(let i=0;i<m.count;i++){
        m.getMatrixAt(i,mat)
        pos.setFromMatrixPosition(mat)
        if(Math.hypot(pos.x-p.x,pos.z-p.z)<1e-3){
          m.getColorAt(i,color)
          return {mesh:m,y:pos.y,color:color.clone()}
        }
      }
    }
    return null
  }
  function typeCount(){
    let total=0
    for(const suffix of ['',' • distant']){
      const m=shelter.getObjectByName('Moored • '+p.type+suffix)
      if(m?.isInstancedMesh&&m.visible)total+=m.count
    }
    return total
  }
  camera.position.set(p.x,seaLevel+4,p.z+6)
  camera.lookAt(p.x,seaLevel,p.z)

  // 1. Intact moored boat floats at seaLevel with bright tint.
  model.update(19,1/60,camera,storm,{time:19,damageChunks:[]})
  const intact=findBoat()
  assert.ok(intact)
  const intactCount=typeCount()
  assert.ok(Math.abs(intact.y-seaLevel)<.5)
  assert.ok(intact.color.r>.7)

  // 2. Destroyed moored boat tilts/sinks and chars over 4.5s.
  model.update(21,2.2,camera,storm,{time:21,damageChunks:[[id,hp]]})
  const sinking=findBoat()
  assert.ok(sinking)
  assert.ok(sinking.y<seaLevel-.5)
  assert.ok(sinking.color.r<.6&&sinking.color.g<.6&&sinking.color.b<.6)

  // 3. Once elapsed >= 4.5s, omitted from InstancedMesh.
  model.update(24,2.5,camera,storm,{time:24,damageChunks:[[id,hp]]})
  assert.equal(findBoat(),null)
  assert.equal(typeCount(),intactCount-1)

  // 4. Respawn (dmg === 0) restores boat cleanly on berth with original tint.
  model.update(50,1/60,camera,storm,{time:50,damageChunks:[]})
  const respawned=findBoat()
  assert.ok(respawned)
  assert.equal(typeCount(),intactCount)
  assert.ok(Math.abs(respawned.y-seaLevel)<.5)
  assert.ok(respawned.color.r>.7)

  // A networked wreck follows the room clock even if the pilot turns away
  // mid-sink, pauses rendering or enters the harbour after the blast.
  const stamp=[[id,hp,undefined,5000]]
  model.update(51,0,camera,storm,{time:51,damageChunks:stamp})
  const at51=findBoat().y
  model.update(53,2,camera,storm,{time:51,damageChunks:stamp})
  assert.equal(findBoat().y,at51)
  camera.position.set(0,150,0)
  model.update(54,.01,camera,storm,{time:54,damageChunks:stamp})
  assert.equal(shelter.visible,false)
  camera.position.set(p.x,seaLevel+4,p.z+6)
  model.update(55,.01,camera,storm,{time:55,damageChunks:stamp})
  assert.equal(findBoat(),null)

  model.dispose()
  assert.equal(scene.children.length,0)
})
