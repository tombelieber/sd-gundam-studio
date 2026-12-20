import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { recovery } from './aim-recovery.mjs'
import { aimRegistered } from './aim-registered.mjs'

const v=(x,y,z)=>new Vector3(x,y,z)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-6,`${a.toArray()} ≠ ${b.toArray()}`)

test('left and right fly-bys recover on the same sight line at 30–240 Hz',()=>{
  function run(rate,speed,side,yaw){
    const correct=recovery(),out=v()
    const rot=p=>p.applyAxisAngle(v(0,1,0),yaw)
    const hit=rot(v(side*.8,0,-8)),samples=[]
    let prev
    for(let i=0;i<=.4*rate;i++){
      const t=i/rate,pivot=rot(v(0,0,-speed*t)),focus=rot(v(0,0,-speed*t-54))
      const weight=Math.min(1,Math.max(0,2-5*t))
      const original=[pivot.clone(),focus.clone(),hit.clone()]
      assert.equal(correct(out,pivot,focus,hit,t,speed,weight),out)
      assert.deepEqual([pivot,focus,hit],original)
      if(!i)near(out,hit)
      const ray=out.clone().sub(pivot)
      assert.ok(ray.dot(focus.sub(pivot))>0)
      if(prev)assert.ok(ray.angleTo(prev)*rate/60<.24)
      prev=ray
      if(i%(rate/30)===0){
        const local=out.clone().applyAxisAngle(v(0,1,0),-yaw)
        local.x*=side
        samples.push(local)
      }
    }
    return samples
  }
  for(const speed of [21,70]){
    const benchmark=run(240,speed,1,0)
    for(const hz of [30,60,120])for(const side of [-1,1]){
      run(hz,speed,side,1.1).forEach((p,i)=>near(p,benchmark[i]))
    }
  }
})

test('the shared recoil point clears a frozen burst, preserves the next release and ignores previews',()=>{
  const aimPilot={root:{visible:true},mesh:{visible:true,userData:{}},byName:{'ZGMF-X20A':{}},anchors:{}}
  const cue={weapon:4,elapsed:0}
  Object.assign(aimPilot.mesh.userData,{cue,gear:{phase:'attack',draw:0}})
  const me={id:0,hp:100,x:0,y:0,z:0,yaw:0,pitch:0,target:-1,vz:-70}
  const state={players:[me]},aim=aimRegistered({pilot:()=>aimPilot})
  const tick=(events,dt=1/60)=>aim(me,state,events,dt,false)
  const launch=z=>[-1,1].map(x=>Object.freeze({type:'burst',weapon:4,id:0,target:-1,x,y:1.6,z}))
  const first=launch(-5.5)
  for(const [i,p] of tick(first,1/240).entries())near(p,v().copy(first[i]))
  for(let k=1;k<=12;k++){
    me.z=-70*Math.min(k,8)/60
    if(k>8)me.vz=0
    for(const p of tick([]))assert.ok(me.z-p.z>=3.849)
  }
  const next=launch(me.z-8)
  for(const [i,p] of tick(next,1/240).entries())near(p,v().copy(next[i]))
  // Preview shots must neither wipe nor overwrite the confirmed target lock.
  for(const [i,p] of tick([{...next[0],preview:true}]).entries())near(p,v().copy(next[i]))
  assert.equal(tick([]).length,2)
  cue.weapon=2
  assert.equal(tick([]).length,0)
})
