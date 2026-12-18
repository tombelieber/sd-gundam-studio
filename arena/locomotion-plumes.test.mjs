import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Vector3 } from 'three'
import { aimRegistered } from './aim-registered.mjs'
import { plumeClearance } from './locomotion-plumes.mjs'
import { applyDamage, chunkById, firstStructure } from './destruction.mjs'

function fixture(y=2){
  const root=new Object3D(),mesh=new Object3D(),node=new Object3D(),tip=new Object3D()
  root.add(mesh)
  mesh.add(node)
  node.add(tip)
  mesh.rotation.set(.32,-1.04,.24)
  mesh.scale.setScalar(.392)
  const seat=new Vector3(0,1.326,0)
  tip.position.set(.42,3.548,0)
  node.position.copy(mesh.worldToLocal(new Vector3(14,y,38)))
  mesh.userData.gear={id:'wings',phase:'attack',panels:{L:0,R:0},draw:1}
  mesh.userData.cue={clip:'Aurora',weapon:6,weight:1,elapsed:0}
  root.updateMatrixWorld(true)
  const pilot={root,mesh,bones:[node],anchors:{plume0R:tip},asset:{poses:{rest:[{p:seat}]}},
    byName:{'ZGMF-X20A':mesh,'Plume0.R':node}}
  const p={id:0,hp:300,x:14,y:8,z:38,pitch:0,yaw:0,target:-1}
  return {pilot,p,node,tip,seat}
}

test('a detached carrier above a surviving roof keeps its launch ray on the server contact',()=>{
  const {pilot,p,node,tip}=fixture()
  const register=aimRegistered({pilot:()=>pilot})
  const shot=Object.freeze({type:'missile',id:0,weapon:6,target:-1,x:-5,y:1.6,z:4})
  register(p,{players:[p]},[shot],1/60,false)
  const pos=node.getWorldPosition(new Vector3())
  assert.ok(Math.abs(pos.x-14)<1e-9&&Math.abs(pos.z-38)<1e-9)
  assert.ok(pos.y>8&&tip.getWorldPosition(new Vector3()).y>8)
  const ray=new Vector3(0,1,0).transformDirection(tip.matrixWorld)
  assert.ok(ray.angleTo(new Vector3().copy(shot).sub(tip.getWorldPosition(new Vector3())))<1e-6)
})

test('a destroyed roof, high flight and attached units preserve the original transform',()=>{
  const hit=firstStructure({x:14,y:3,z:30},{x:14,y:3,z:45})
  const broken={damageChunks:[]}
  applyDamage(broken,hit.id,chunkById(hit.id).hp)
  for(const mode of ['broken','high','attached']){
    const {pilot,p,node,seat}=fixture(mode==='high'?23:2)
    if(mode==='attached')node.position.copy(seat)
    pilot.root.updateMatrixWorld(true)
    const before=node.matrixWorld.clone()
    plumeClearance()(pilot,p,mode==='broken'?broken:{},1/60)
    assert.deepEqual(node.matrixWorld,before)
  }
})
