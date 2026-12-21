import test from 'node:test'
import assert from 'node:assert/strict'
import {createRoom} from './net.mjs'
import {roomMode,offlineMode} from './battle-modes.mjs'
import {getInvitation} from './options.mjs'
import {hintForKey,roomShard,publicShards,validShard} from './network-regions.mjs'
import {validRoom} from './network-admission.mjs'
import {createMatch,join,leave,step} from './sim.mjs'
import {decodeFrame,encodeFrame} from './network-wire.mjs'
import {smoother} from './network-smoothing.mjs'

test('flight invites pin the region, public worlds never spill across regions', async () => {
  for (const region of ['apac','wnam','enam','weur']) {
    const room = createRoom('flight',region)
    assert.equal(getInvitation('https://example.org/play#room='+room),room)
    assert.equal(roomMode(room),'flight')
    assert.equal(offlineMode(roomMode(room)),'flight')
    assert.equal(hintForKey(await roomShard(room)),region)
    assert.deepEqual(publicShards('flight',region).map(hintForKey),[region,region])
  }
  assert(!validRoom('fly-r4-'+'a'.repeat(32)))
  assert(!validShard('v2/flight/2/0'))
  assert(!validShard('v2/flight/0/4'))
})

test('all ten seats fly past match bounds with no targets, bots, depletion or timer', () => {
  const s = createMatch('shared-flight')
  for (let id = 0; id < 10; id++) {
    const p = join(s,id,id%3,'Pilot '+id)
    Object.assign(p,{x:545,y:105,z:45+id*4,vx:70,yaw:Math.PI/2,invuln:0})
    assert.equal(p.team,0)
    assert.equal(p.bot,false)
  }
  const input = {mz:1,boost:true,weapon:2,yaw:Math.PI/2,pitch:0}
  step(s,s.players.map(()=>input),.5)
  assert(s.players.every(p=>p.x>570&&p.boost===100))
  for(let weapon=1;weapon<=10;weapon++){
    s.players[9].sp=100
    step(s,s.players.map(()=>({weapon,fire:true,lock:true,yaw:0})),.7)
    assert(s.players.every(p=>p.hp===p.maxHp&&p.target===-1))
  }
  const view = smoother()
  const push = () => view.push({...decodeFrame(JSON.parse(encodeFrame(s))),airspace:s.airspace})
  push()
  leave(s,0)
  step(s,[],.04)
  push()
  assert(view.sample(.016,input,9).players[0].vacant)
  join(s,0,2,'New')
  step(s,[],.04)
  push()
  assert.equal(view.sample(.016,input,9).players[0].name,'New')
  step(s,[],181)
  assert.equal(s.winner,null)
})

test('PvP has ten independent sides, protected spawns, no score limit and no target through a wall', () => {
  const s = createMatch('pvp')
  for(let id=0;id<10;id++)join(s,id,0,'Pilot '+id)
  assert.equal(new Set(s.players.map(p=>p.team)).size,10)
  const a=s.players[8], b=s.players[9]
  const inputs=[]
  inputs[8]={fire:true,weapon:2,yaw:0,lock:true}
  Object.assign(a,{x:0,y:120,z:30})
  Object.assign(b,{x:0,y:120,z:5})
  step(s,inputs,1/60)
  assert.equal(b.hp,b.maxHp)
  assert.equal(a.target,-1)
  step(s,[],2)
  b.hp=1
  step(s,inputs,10/60)
  assert.equal(b.hp,0)
  assert.equal(a.kills,1)
  assert.ok(b.respawn>3.2 && b.respawn<=3.5)
  step(s,[],3.6)
  assert.equal(b.hp,b.maxHp)
  assert(b.invuln>0)
  assert.equal(b.team,9)
  assert.deepEqual(s.score,[0,0])
  assert.equal(s.winner,null)
  Object.assign(a,{x:-151,y:17.4,z:90,yaw:Math.PI})
  Object.assign(b,{x:-151,y:17.4,z:143,invuln:0})
  inputs[8].yaw=Math.PI
  step(s,inputs,20/60)
  assert.equal(a.target,-1)
  assert.equal(b.hp,b.maxHp)
  assert(s.damageChunks.length)
})

test('PvP and peaceful links are distinct from each other and from all match queues',async()=>{
  for(const region of ['apac','wnam','enam','weur']){
    const room=createRoom('pvp',region)
    assert.equal(roomMode(room),'pvp')
    assert.equal(offlineMode('pvp'),'flight')
    assert.equal(hintForKey(await roomShard(room)),region)
    const keys=publicShards('pvp',region)
    assert.deepEqual(keys.map(hintForKey),[region,region])
    assert(!keys.some(k=>publicShards('flight',region).includes(k)))
  }
  assert(!validRoom('ffa-r5-'+'0'.repeat(32)))
})
