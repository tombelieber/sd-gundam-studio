import assert from 'node:assert/strict'
import test from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {chase} from './chase.mjs'

function pass(rate,speed,view=0){
  const dt=1/rate,camera=new PerspectiveCamera(54,1.6,.14,3500),follow=chase(camera)
  for(let j=0;j<view;j++)follow.cycle()
  const me={id:0,team:0,hp:100,x:0,y:70,z:0,vx:0,vy:0,vz:-speed,yaw:0,pitch:0,
    dashing:speed===70,target:-1}
  const other={id:5,team:1,hp:100,x:0,y:70,z:0}
  const state={players:[me,other],damageChunks:[]}
  const input={yaw:0,pitch:0,boost:me.dashing,mz:1,lock:false}
  const tick=k=>{
    me.z=3-k*dt*speed
    follow.update(me,input,dt,[],1+k*dt,state)
    return camera.getWorldDirection(new Vector3())
  }
  const centered=z=>{
    const p=new Vector3(0,71.6,z).project(camera)
    assert.ok(Math.hypot(p.x,p.y)<1e-6)
  }
  return {tick,centered,input,me,other,follow}
}

test('a close fly-by eases the empty sight line without losing a visible subject',()=>{
  for(const rate of [30,60,120,240])for(const speed of [21,70])for(const view of [0,1,2]){
    const {tick,centered,me}=pass(rate,speed,view)
    let prior
    for(let i=-Math.floor(.25*rate);i<=Math.ceil(.16*rate);i++){
      const d=tick(i)
      if(i<0)centered(0)
      else assert.ok(d.angleTo(prior)*rate/60<.1,'lost subject at '+rate+' Hz')
      prior=d
    }
    centered(me.z-30)
  }
})

test('new subjects, locks and resets immediately supersede the lost point',()=>{
  for(const mode of ['next','lock','reset']){
    const {tick,centered,input,me,other,follow}=pass(60,70)
    for(let i=-6;i<=1;i++)tick(i)
    if(mode==='reset')follow.reset()
    else other.z=-17
    if(mode==='lock'){me.target=other.id;input.lock=true}
    tick(2)
    centered(mode==='reset'?me.z-30:other.z)
  }
})
