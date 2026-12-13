import {test} from 'node:test'
import assert from 'node:assert/strict'
import {frame,duration,actions,frameDelta} from './wing/score.js'
test('seeking backwards recovers the same pose',()=>{
 for(const id of [...Object.keys(actions),'reel']){
  const t=duration(id)/3
  const pose=frame(id,t)
  frame(id,duration(id))
  assert.deepEqual(frame(id,t),pose)
 }
})
test('the fold opens, holds and closes',()=>{
 assert.deepEqual([0,2.4,4.8].map(t=>frame('hinges',t).k),[0,1,0])
})
test('loading the wing view cannot run its clock backwards',()=>{
 assert.equal(frameDelta(0,1750),0)
 assert.equal(frameDelta(1750,1520),0)
 assert.equal(frameDelta(1750,1750),0)
 assert.equal(frameDelta(1750,1766),.016)
 assert.equal(frameDelta(1766,4030),.09)
})
