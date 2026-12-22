import {test} from 'node:test'
import assert from 'node:assert/strict'
import {changeover} from './changeover.js'
test('wing and pod states retract continuously before a new take',()=>{
 const change=changeover()
 let called=0
 change.queue({duration:2,type:'state'},2,()=>called++)
 let t=2
 while(change.active){
  const next=change.advance(1/60)
  if(next!==null){assert.ok(next>=0&&next<t&&t-next<.08);t=next}
 }
 assert.ok(t<.01);assert.equal(called,1)
})
test('late attack finishes, and a scrub can cancel it',()=>{
 const change=changeover()
 change.queue({duration:3,type:'attack'},2,()=>assert.fail())
 assert.ok(change.advance(.05)>2)
 change.cancel()
 assert.equal(change.advance(3),null)
})

test('a Kit selection exposes the destination and pauses at the catalog frame only once',()=>{
 const move=changeover(),to={duration:4,hero:2.41,type:'attack'}
 const from={duration:3,type:'state'}
 move.queue(from,2,()=>{move.cancel();move.hold(to)},to)
 assert.equal(move.target,to)
 while(move.active)move.advance(.01)
 assert.equal(move.target,null)
 assert.equal(move.reached(to,to.hero-.001),false)
 assert.equal(move.reached(from,to.hero+.002),false)
 assert.equal(move.reached(to,to.hero+.002),true)
 assert.equal(move.reached(to,to.duration),false)
 move.hold(to);move.cancel()
 assert.equal(move.reached(to,to.hero),false)
})
