import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {chase} from './chase.mjs'
import {arsenal} from './arsenal.mjs'
import {trace,center,impact} from './sim-aim.mjs'

function rig(view,aspect=1.6,weapon=2){
  const camera=new PerspectiveCamera(54,aspect,.14,3500),follow=chase(camera)
  if(view==='inside')follow.toggle()
  else for(let i=0;i<view;i++)follow.cycle()
  const me={id:0,team:0,hp:100,x:0,y:29,z:0,vx:0,vy:0,vz:0,target:-1,yaw:0,pitch:0,weapon}
  const q={id:1,team:1,hp:100,x:0,y:29,z:-60}
  const state={players:[me,q],damageChunks:[]}
  const input={yaw:0,pitch:0,weapon}
  function update(){
    me.yaw=input.yaw
    me.pitch=input.pitch
    follow.update(me,input,1/60,[],0,state,true)
    return new Vector3().copy(center(q)).project(camera)
  }
  return {camera,follow,me,q,state,input,update}
}

test('a visible centered rifle target stays inside the ordinary manual shot ray',()=>{
  for(const view of [0,1,2,'inside'])for(const aspect of [1.6,.65])for(const weapon of [2,9,10]){
    for(const depth of [6,8,10,12,14,16,18,20,24,28,30,40,50,60,arsenal[weapon].range]){
      const {camera,me,q,state,input,update}=rig(view,aspect,weapon)
      q.z=-depth
      // Steer only the test camera to the center of the existing HUD.
      // At close range an exactly axial pilot is already centered.
      let ndc=update()
      if(depth<=18||view==='inside')assert.ok(Math.hypot(ndc.x,ndc.y)<1e-6)
      for(let i=0;i<20&&Math.hypot(ndc.x,ndc.y)>1e-7;i++){
        const slope=Math.tan(camera.fov*Math.PI/360)
        input.yaw+=Math.atan(ndc.x*slope*aspect)
        input.pitch+=Math.atan(ndc.y*slope)
        ndc=update()
      }
      assert.ok(Math.hypot(ndc.x,ndc.y)<1e-6)
      assert.equal(trace(state,me,arsenal[weapon].range),q,view+' at '+depth)
      assert.equal(me.target,-1)
    }
  }
})

test('manual convergence is independent of distant targets and cannot see through cargo',()=>{
  const {camera,me,q,state,input,update}=rig(0)
  for(const wall of [false,true]){
    if(wall){
      Object.assign(me,{x:12,y:0,z:30})
      Object.assign(q,{x:12,y:0,z:52})
      input.yaw=Math.PI
    }
    const saved=structuredClone({q,input})
    update()
    const view=camera.matrixWorld.clone()
    if(wall){
      assert.equal(trace(state,me,76),undefined)
      assert.equal(impact(me,76,[]).z,35)
    }
    assert.deepEqual({q,input},saved)
    q.hp=0
    update()
    assert.ok(view.equals(camera.matrixWorld))
    q.hp=100
  }
})

test('locks, fully guarded, stowed and non-rifle views keep the existing sight',()=>{
  for(const options of [{lock:true},{guard:3},{stow:true},{weapon:1},{weapon:5}]){
    const {me,q,input,camera,update}=rig(0)
    Object.assign(input,options)
    if(input.lock)me.target=q.id
    update()
    const sight=new Vector3(0,30.6,input.lock?q.z:-30).project(camera)
    assert.ok(Math.hypot(sight.x,sight.y)<1e-6)
  }
})

test('a sudden close contact eases the camera without steering a manual command',()=>{
  for(const view of [0,1,2]){
    const {me,q,input,camera,update}=rig(view)
    q.hp=0
    q.z=-6
    update()
    let previous=camera.getWorldDirection(new Vector3())
    q.hp=100
    for(let i=0;i<9;i++){
      const pos=update()
      const next=camera.getWorldDirection(new Vector3())
      assert.ok(next.angleTo(previous)<.07)
      assert.equal(input.yaw,0)
      assert.equal(input.pitch,0)
      assert.equal(me.target,-1)
      if(i===8)assert.ok(Math.hypot(pos.x,pos.y)<1e-6)
      previous=next
    }
  }
})
