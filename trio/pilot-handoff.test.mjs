import assert from 'node:assert/strict'
import {test} from 'node:test'
import {registerHooks} from 'node:module'
import {Group} from 'three'
import {pilotControl} from './pilot-control.js'
import {pilotMotion} from './pilot-motion.js'

const hook=registerHooks({
 resolve(key,context,next){
  if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
  return next(key==='./stage/effects'?'./stage/effects.js':key,context)
 }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())

// Exercise both clocks together. At the end of a state take the player
// stops advancing but the Pilot rail can still move until the next take.
function pilot(unit){
 const root=new Group(),motion=pilotMotion(unit)
 const {actions}=library[unit]
 const clips=new Map(actions.map(clip=>[clip.id,clip]))
 const changes=[]
 let clip,t,playing
 function play(id,at=0){
  if(clip?.id!==id)changes.push([clip?.id,t,id,at])
  clip=clips.get(id)
  t=at
  playing=true
 }
 const p=pilotControl({unit,actions,play}),s=p.state
 play(p.resting())
 function tick(dt=1/60){
  motion.update(dt,root,0,0,s.flying,false,s.active==='dash',s)
  if(s.drawing&&motion.drawn())p.drawn()
  if(!playing)return
  const next=p.sample(clip,t+dt)
  if(next===null)return
  t=next
  if(t>=clip.duration){
   if(clip.type==='state')playing=false
   else t=0
  }
 }
 function wait(seconds){for(let f=0;f<Math.round(seconds*60);f++)tick()}
 function until(id){
  for(let f=0;f<720&&clip.id!==id;f++)tick()
  assert.equal(clip.id,id)
 }
 wait(.1)
 return {p,s,changes,tick,wait,until}
}
const blades={destiny:'arondight','infinite-justice':'staff',legend:'sabers'}
for(const unit of Object.keys(library)){
 test(unit+' · releasing a guard queued during stow still starts the launch at zero',()=>{
  const {p,s,wait,until}=pilot(unit)
  p.stow()
  wait(.15)
  p.toggleFlight()
  wait(.15)
  p.hold('guard','shift',true)
  wait(.15)
  p.hold('guard','shift',false)
  assert.ok(s.landing&&s.parked)
  until('flight')
  assert.equal(s.t,0)
  assert.ok(!s.landing&&s.stowed)
 })
 test(unit+' · parked rifle draws before a signal and returns through the same socket',()=>{
  const {p,s,changes,wait,tick,until}=pilot(unit)
  p.stow()
  wait(2)
  const id=s.active,t=s.t
  p.perform('hello')
  tick(0)
  assert.equal(s.active,id)
  wait(.25)
  assert.ok(s.t>0&&s.t<t)
  until('wave')
  assert.ok(s.parked&&!s.stowed)
  assert.ok(changes.at(-1)[1]<.02)
  until(id)
  assert.equal(s.t,0)
  wait(2)
  assert.equal(s.t,t)
  assert.ok(s.stowed)
 })
 test(unit+' · each incompatible sortie lowers the wings and relaunches after the action',()=>{
  for(const via of ['guard','rifle','flight','blade','same-frame']){
   const {p,s,wait,until}=pilot(unit)
   p.toggleFlight()
   wait(5.1)
   if(via==='guard'){p.hold('guard','shift',true);wait(2.6)}
   if(via==='rifle'){p.attack();wait(1.2)}
   if(via==='same-frame')p.attack()
   const from=s.active
   if(via==='blade'){p.select(blades[unit]);p.attack()}
   else p.perform('wave')
   wait(.15)
   assert.equal(s.active,from)
   assert.ok(s.landing&&s.flying)
   until(via==='blade'?blades[unit]:'wave')
   assert.equal(s.t,0)
   assert.ok(s.landing)
   until('flight')
   assert.equal(s.t,0)
   assert.ok(s.flying&&!s.landing)
  }
 })
 test(unit+' · a guard carries a parked rifle through a cancelled gesture or a queued counter',()=>{
  for(const counter of [false,true]){
   const {p,s,wait,until}=pilot(unit)
   p.stow()
   wait(.6)
   const id=s.active
   p.hold('guard','shift',true)
   assert.equal(s.active,id)
   wait(3.2)
   assert.equal(s.active,'guard')
   assert.ok(s.railTime>1)
   if(counter){
    p.select('rifle')
    wait(.1)
    p.attack()
    assert.ok(s.drawing&&!s.firing)
    until(unit==='legend'?'aegis':'rifle')
    assert.ok(s.firing&&s.railTime===0)
   }else{
    p.perform('wave')
    wait(.18)
    assert.ok(s.drawing&&!s.stowed)
    p.move()
    assert.equal(s.active,'guard')
    until(id)
    assert.ok(s.t>1&&s.stowed)
   }
  }
 })
 test(unit+' · moving during a pending emote continues the current take',()=>{
  for(const airborne of [true,false]){
   const {p,s,wait}=pilot(unit)
   if(airborne)p.toggleFlight()
   else p.stow()
   wait(5.1)
   p.perform('wave')
   wait(.6)
   const at=s.t
   p.move()
   assert.equal(s.t,at)
   wait(6)
   assert.equal(s.active,p.resting())
   assert.equal(s.emote,null)
  }
 })
 test(unit+' · a new command replaces the previous airborne request before touchdown',()=>{
  const {p,s,changes,wait,until}=pilot(unit)
  p.toggleFlight()
  wait(5.1)
  p.select(blades[unit])
  p.attack()
  wait(.55)
  p.select('rifle')
  wait(4)
  assert.equal(s.active,'flight')
  assert.ok(!changes.some(([, ,id])=>id===blades[unit]))
  p.stow()
  wait(2)
  p.perform('wave')
  wait(.16)
  p.attack()
  until('rifle')
  assert.ok(s.firing&&!s.parked&&s.railTime===0)
  assert.ok(!changes.some(([, ,id])=>id==='wave'))
 })
}

test('Destiny · a signal on the first launch frame draws along the full rifle rail',()=>{
 const {p,s,wait,tick,until}=pilot('destiny')
 p.stow()
 wait(.65)
 p.toggleFlight()
 wait(.65)
 assert.equal(s.active,'flight')
 assert.equal(s.t,0)
 const at=s.railTime
 p.perform('wave')
 tick()
 assert.ok(s.drawing&&s.railTime>at-.02&&s.railTime<at)
 until('wave')
 assert.equal(s.railTime,0)
})

test('Destiny · both bracers retract and free the rifle before raising the physical shield',()=>{
 for(const pause of [3.3,5.3]){
  const {p,s,changes,wait,until}=pilot('destiny')
  p.hold('guard','shift',true)
  wait(2.6)
  p.cycleCover()
  wait(pause)
  assert.equal(s.active,'dualSolidus')
  p.cycleCover()
  assert.equal(s.active,'dualSolidus')
  until('shieldLong')
  assert.ok(changes.at(-1)[1]<.02)
  assert.equal(s.t,0)
  wait(2)
  assert.equal(s.t,1.6)
 }
})

for(const unit of Object.keys(library))test(unit+' · acknowledge a trigger immediately while drawing and raising the left shield',()=>{
 const {p,s,wait,tick}=pilot(unit)
 p.stow();wait(2.53);p.stow();wait(.9)
 p.hold('guard','shift',true);wait(.92)
 p.hold('fire','space',true)
 assert.equal(p.pendingFire,true)
 for(let f=0;f<140&&!s.firing;f++)tick()
 assert.equal(s.firing,true)
 assert.equal(p.pendingFire,false)
 assert.equal(s.active,unit==='legend'?'aegis':'rifle')
})
