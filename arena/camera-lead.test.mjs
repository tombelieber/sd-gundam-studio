import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {chase} from './chase.mjs'
import {cameraLead} from './camera-lead.mjs'
import {applyDamage,chunkById,firstStructure} from './destruction.mjs'
import {obstruction} from './map.mjs'
import {createMatch,join,step} from './sim.mjs'

test('boosting around a tight Central corner keeps clear without one-frame retraction',()=>{
  const dt=1/60
  for(const yaw of [-1.34,.1,.75]){
    const state=createMatch('flight',.5)
    const p=join(state,0,0,'Vector')
    Object.assign(p,{x:185,y:18,z:24,yaw,pitch:-.03})
    const camera=new PerspectiveCamera(54,1.6,.14,3500)
    const follow=chase(camera)
    const previous=new Vector3(),pivot=new Vector3()
    for(let i=0;i<450;i++){
      const input={mx:i>=128?-1:0,mz:1,yaw,pitch:p.pitch,boost:true,jump:false}
      step(state,[input],dt)
      pivot.set(p.x,p.y+1.6,p.z)
      follow.update(p,input,dt,state.events.splice(0),i*dt,state)
      assert.equal(obstruction(pivot,camera.position,.24),1)
      if(i)assert.ok(previous.distanceTo(camera.position)<2.1,'abrupt camera at '+yaw+' on frame '+i)
      previous.copy(camera.position)
    }
  }
})

test('the chase camera and boost probe follow a breach beneath an intact IFC floor',()=>{
  const x=-150.35,y=19,dt=1/60
  const from={x,y,z:90},to={x,y,z:143}
  const face=firstStructure(from,to,[])
  assert.ok(face)
  const state=createMatch('flight',.5),p=join(state,0,0,'Vector')
  const camera=new PerspectiveCamera(54,1.6,.14,3500)
  const follow=chase(camera)
  follow.cycle()
  follow.cycle() // Centre the boom and level it through the opening.
  Object.assign(p,{x,y:y-1.6,z:face.z-2,yaw:0,pitch:Math.atan2(1.4,6.5)})
  const tick=()=>follow.update(p,{yaw:p.yaw,pitch:p.pitch},dt,[],0,state)

  // The dash starts in clear air, reversing towards the two walls.
  const pilot={...p,z:face.z-9,vz:70,pitch:0,dashing:true}
  const input={mx:0,mz:-1,yaw:0,pitch:0,boost:true}
  const limit=cameraLead()
  const look=()=>limit(pilot,input,dt,state,{x,y,z:pilot.z},{x,y,z:pilot.z+7.8},1)
  const closed=look()
  assert.ok(closed<1)
  tick()
  assert.ok(camera.position.z<face.z)
  applyDamage(state,face.id,chunkById(face.id).hp)
  for(let i=0;i<32;i++)tick()
  assert.ok(camera.position.z>face.z+4)

  const rear=firstStructure(from,to,state.damageChunks)
  assert.ok(rear&&rear.z>camera.position.z)
  const partial=look()
  assert.ok(partial>closed&&partial<1)
  applyDamage(state,rear.id,chunkById(rear.id).hp)
  assert.equal(look(),1)

  // Within the tunnel the camera can tilt below eye level even though
  // the tower still has an intact storey above the pilot.
  p.z=face.z+2
  p.pitch=.8
  tick()
  assert.ok(camera.position.y<y-2)
  assert.equal(obstruction({x,y,z:p.z},camera.position,.24,state.damageChunks),1)
})

test('boost lookahead tracks intact, dented and destroyed deck cargo',()=>{
  const x=12.5,y=3
  const box=firstStructure({x,y,z:30},{x,y,z:45},[])
  assert.ok(box)
  const state=createMatch('flight',.5),p=join(state,0,0,'Vector')
  Object.assign(p,{x,y:y-1.6,z:box.z-9,vz:70,yaw:0,pitch:0,dashing:true})
  const input={mx:0,mz:-1,yaw:0,pitch:0,boost:true}
  const limit=cameraLead()
  const look=()=>limit(p,input,1/60,state,{x,y,z:p.z},{x,y,z:p.z+7.8},1)
  const intact=look()
  assert.ok(intact<1)
  applyDamage(state,box.id,chunkById(box.id).hp-1)
  assert.equal(look(),intact)
  applyDamage(state,box.id,1)
  assert.equal(look(),1)
})
