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

test('first-person camera recoil rises smoothly, stays frame-rate invariant and avoids center roll',()=>{
  const setup=(hz)=>{
    const camera=new PerspectiveCamera(54,1.6,.14,3500),follow=chase(camera)
    follow.toggle()
    const me={id:0,team:0,hp:100,x:0,y:10,z:0,vx:0,vy:0,vz:0,yaw:0,pitch:0,dashing:false,target:-1,weapon:2}
    const state={players:[me],damageChunks:[]}
    const input={yaw:0,pitch:0,lock:false}
    let t=0
    const step=(events=[],reduced=false)=>{
      t+=1/hz
      follow.update(me,input,1/hz,events,t,state,reduced)
      const dir=camera.getWorldDirection(new Vector3())
      const right=new Vector3(1,0,0).applyQuaternion(camera.quaternion)
      return {pitch:dir.y,roll:right.y,fov:camera.fov}
    }
    return {step,follow}
  }

  // Smooth multi-frame rise at 240 Hz without a 1-frame teleport.
  const fine=setup(240)
  const s1=fine.step([{id:0,type:'shot',weapon:2,hand:1}])
  const s2=fine.step()
  fine.step()
  const s4=fine.step()
  assert.ok(s1.pitch>0&&s1.pitch<s2.pitch&&s2.pitch<s4.pitch)
  assert.ok(s1.roll>0)

  // Exact frame-rate invariance across rapid alternating rifle fire.
  const run=(hz)=>{
    const {step}=setup(hz),marks=[],gap=hz/5,mark=hz/10
    let hand=1
    for(let i=0;i<hz;i++){
      const ev=i%gap===0?[{id:0,type:'shot',weapon:2,hand}]:[]
      if(ev.length)hand=3-hand
      const sample=step(ev)
      if((i+1)%mark===0)marks.push(sample)
    }
    return marks
  }
  const m60=run(60),m240=run(240)
  assert.equal(m60.length,m240.length)
  for(let i=0;i<m60.length;i++){
    assert.ok(Math.abs(m60[i].pitch-m240[i].pitch)<1e-6)
    assert.ok(Math.abs(m60[i].roll-m240[i].roll)<1e-6)
  }

  // Center weapons pitch without false roll; multi-target bursts deduplicate; reduced motion clears state.
  for(const weapon of [5,7,8]){
    const center=setup(60).step([{id:0,type:'shot',weapon}])
    assert.ok(center.pitch>0&&Math.abs(center.roll)<1e-9)
  }
  const b1=setup(60).step([{id:0,type:'burst',weapon:4,target:1}])
  const b4=setup(60).step([1,2,3,4].map(target=>({id:0,type:'burst',weapon:4,target})))
  assert.ok(Math.abs(b1.pitch-b4.pitch)<1e-9&&Math.abs(b1.fov-b4.fov)<1e-9)

  const quiet=setup(60)
  quiet.step([{id:0,type:'shot',weapon:2,hand:1}])
  const cleared=quiet.step([],true)
  assert.ok(Math.abs(cleared.pitch)<1e-9&&Math.abs(cleared.roll)<1e-9)
  const resumed=quiet.step([],false)
  assert.ok(Math.abs(resumed.pitch)<1e-9&&Math.abs(resumed.roll)<1e-9)
})
