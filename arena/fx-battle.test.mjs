import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { effects } from './effects.mjs'
import { lifespan } from './fx-actions.mjs'
import { obstruction } from './map.mjs'
import { createMatch,step } from './sim.mjs'

function setup(anchor) {
  const scene=new Scene(),camera=new PerspectiveCamera()
  const fx=effects(scene,anchor)
  const players=Array.from({length:10},(_,id)=>({
    id,team:id<5?0:1,x:id*2,y:0,z:0,hp:420,shield:0,invuln:0,
    yaw:0,vx:0,vy:0,vz:0,dashing:false,
  }))
  const state={players}
  const me=players[0]
  camera.position.set(0,5,8)
  let t=0
  function frame(events=[],dt=1/60) {
    t+=dt
    fx.update(state,events,me,dt,t,camera)
  }
  function geometry(name='Combat trails'){
    return scene.getObjectByName(name).geometry
  }
  return {scene,fx,players,frame,geometry,me}
}

function event(type,id=0) {
  return {type,id,target:5,x:10,y:1.6,z:-12,amount:43,combo:1}
}

function validate(geometry) {
  const {count}=geometry.drawRange
  assert.ok(count>0&&count<=geometry.index.count)
  assert.equal(count%6,0)
  const {data}=geometry.attributes.position
  assert.equal(data.updateRanges.length,1)
  assert.equal(data.updateRanges[0].count,count/6*4*data.stride)
  assert.ok(data.array.subarray(0,data.updateRanges[0].count).every(Number.isFinite))
}

test('combat light uses fixed geometry even when deferred events arrive together',()=>{
  const {scene,fx,players,frame,geometry}=setup()
  for(const p of players){
    p.shield=3
    p.vx=60
    p.vy=20
    p.dashing=true
  }
  const pile=Array.from({length:180},(_,i)=>event('burst',i%10))
  frame(pile)
  assert.equal(scene.children.length,5)
  const nozzles=scene.getObjectByName('Backpack nozzles')
  assert.ok(nozzles?.isInstancedMesh)
  assert.equal(nozzles.instanceMatrix.count,2)
  assert.ok(scene.getObjectByName('Combat fragments'))
  assert.equal(scene.getObjectByName('Vanguard fields').count,10)
  const buffers=scene.children.map(o=>o.geometry.attributes.position.array)
  for(const type of Object.keys(lifespan)){
    frame(players.map(p=>event(type,p.id)))
    frame([],1/15)
    validate(geometry())
    validate(geometry('Combat embers'))
  }
  scene.children.forEach((o,i)=>assert.equal(o.geometry.attributes.position.array,buffers[i]))
  fx.clear()
  assert.ok(scene.children.every(o=>!o.visible))
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('each shot samples the alternating muzzle once and snapshots its position',()=>{
  const gun=new Vector3(1,2,3),keys=[]
  const {frame,geometry,fx}=setup((id,name)=>{
    if(!name.startsWith('gun'))return null
    keys.push([id,name])
    return gun
  })
  function emittedAt(pos){
    const g=geometry('Combat embers')
    const attr=g.attributes.position
    for(let i=0;i<g.drawRange.count/6*4;i+=4){
      if(new Vector3().fromBufferAttribute(attr,i).equals(pos))return true
    }
    return false
  }
  const shot=Object.freeze(event('shot'))
  frame([shot])
  gun.set(3,7,9)
  frame()
  assert.ok(emittedAt(new Vector3(1,2,3)))
  assert.ok(!emittedAt(gun))
  frame([shot])
  assert.ok(emittedAt(gun))
  frame([event('spawn'),shot])
  assert.deepEqual(keys,[[0,'gunR'],[0,'gunL'],[0,'gunR']])
  fx.dispose()
})

test('flight trails restart at the pilot after a teleport or a frame gap',()=>{
  const {me,frame,geometry,players,fx}=setup()
  players.length=1
  me.vz=-70
  me.dashing=true
  frame()
  me.z=-2
  frame()
  me.z=-80
  frame()
  const g=geometry()
  validate(g)
  for(let i=0;i<g.drawRange.count/6*4;i++)assert.ok(g.attributes.position.getZ(i)<-70)
  me.hp=0
  frame([event('kill')])
  frame([],2)
  assert.equal(g.drawRange.count,0)
  assert.equal(geometry('Combat embers').drawRange.count,0)
  fx.dispose()
})

test('the missile fan ends on cover when its target dodges behind a wall',()=>{
  const {players,frame,geometry,fx}=setup()
  // Trace the same line across the platform as the authority.
  Object.assign(players[5],{x:9,z:0})
  frame([event('missile')])
  players[5].x=24
  const fraction=obstruction({x:0,y:1.6,z:0},{x:24,y:1.6,z:0})
  assert.ok(fraction>0&&fraction<1)
  frame([], .15)
  frame([], .10)
  const g=geometry('Combat embers')
  const pos=g.attributes.position
  let stopped=false
  for(let i=0;i<g.drawRange.count/6*4;i+=4){
    if(Math.abs(pos.getX(i)-24*fraction)<.01&&Math.abs(pos.getZ(i))<.01)stopped=true
  }
  assert.ok(stopped)
  fx.dispose()
})

test('wing trails retain the same duration on 30 and 120 Hz displays',()=>{
  function span(fps) {
    const {players,frame,geometry,fx,me}=setup()
    players.length=1
    me.vz=-48
    me.dashing=true
    for(let i=0;i<fps;i++){
      me.z=48*(fps-1-i)/fps
      frame([],1/fps)
    }
    const g=geometry(),pos=g.attributes.position
    let far=0
    for(let i=0;i<g.drawRange.count/6*4;i++)far=Math.max(far,pos.getZ(i))
    fx.dispose()
    return far
  }
  const low=span(30),high=span(120)
  assert.ok(low>10&&high>10)
  assert.ok(Math.abs(low-high)<1)
})

test('one authoritative trigger samples the actual firing sockets exactly once',()=>{
  const calls=[]
  const {frame,fx}=setup((id,name)=>{
    if(id===0&&!name.startsWith('jet')&&!name.startsWith('wing'))calls.push(name)
    return null
  })
  function check(weapon,expected,type='shot',hand){
    calls.length=0
    frame([{...event(type),weapon,hand}])
    frame()
    assert.deepEqual(calls,expected)
  }
  check(2,['gunL'],'shot',2)
  check(2,['gunR'],'shot',1)
  check(9,['gunR'])
  check(10,['gunL'])
  check(5,['gunR'])
  check(7,['railR','railL'])
  check(8,['chest'])
  check(4,['gunR','gunL','railR','railL','chest','plume0R','plume0L','plume1R','plume1L','plume2R','plume2L','plume3R','plume3L'],'burst')
  fx.dispose()
})

test('remote beams are divided across all targets without duplicating plumes',()=>{
  const calls=[]
  const {frame,fx,geometry}=setup((id,name)=>{
    if(name.startsWith('plume'))calls.push(name)
    return null
  })
  for(let n=1;n<=5;n++){
    calls.length=0
    const events=Array.from({length:n},(_,i)=>({...event('missile'),target:i+5,weapon:6}))
    frame(events)
    frame([],.22)
    assert.deepEqual(calls.sort(),['plume0L','plume0R','plume1L','plume1R',
      'plume2L','plume2R','plume3L','plume3R'])
    validate(geometry())
    fx.clear()
  }
  fx.dispose()
})

test('blocked hits land at the raised guard without ejecting armour',()=>{
  const shield=new Vector3(10.2,2,1.2)
  const {frame,geometry,players,fx}=setup((id,key)=>id===5&&key==='shieldL'?shield:null)
  players[5].guard=1
  frame([{...event('hit'),weapon:7,z:0,blocked:1}])
  frame([],.04)
  const g=geometry('Combat embers')
  let onGuard=false
  for(let i=0;i<g.drawRange.count/6*4;i+=4){
    if(new Vector3().fromBufferAttribute(g.attributes.position,i).distanceTo(shield)<.001)onGuard=true
  }
  assert.ok(onGuard)
  const chips=geometry('Combat fragments')
  const count=chips.drawRange.count
  for(let i=0;i<count;i++)assert.ok(chips.attributes.mark.getZ(chips.index.getX(i))>=0)
  fx.clear()
  frame([{...event('hit'),weapon:7,z:0,blocked:0}])
  frame([],.05)
  let shard=false
  assert.ok(chips.drawRange.count>0)
  for(let i=0;i<chips.drawRange.count;i++){
    if(chips.attributes.mark.getZ(chips.index.getX(i))<0)shard=true
  }
  assert.ok(shard)
  fx.dispose()
})

test('the hot footprint follows a real wall, never a beam fading at maximum range',()=>{
  const {frame,geometry,fx}=setup()
  const wall={...event('shot'),weapon:2,target:-1,x:13,z:0}
  frame([wall])
  frame([],.77)
  const marks=geometry('Combat fragments')
  assert.equal(marks.drawRange.count,6)
  for(let i=0;i<4;i++){
    const x=marks.attributes.position.getX(i)
    assert.ok(x>12.93&&x<13)
  }
  frame([],.6)
  assert.equal(marks.drawRange.count,0)
  // Simulate 0.5 m of prediction ahead of a range-limited shot.
  frame([{...wall,x:0,y:20,z:-76},{...wall,x:0,y:1.6,z:-75.5}])
  frame([],.06)
  assert.equal(marks.drawRange.count,0)
  fx.dispose()
})

test('long salvos keep finite chip geometry within the original draw budget',()=>{
  const {frame,geometry,fx}=setup()
  const geometryRef=geometry('Combat fragments')
  const buffer=geometryRef.attributes.position.data
  for(let i=0;i<5;i++){
    frame(Array.from({length:40},(_,id)=>({...event('kill',id%10),weapon:8})))
    frame([],.084)
    const {index,drawRange}=geometryRef
    assert.equal(buffer,geometryRef.attributes.position.data)
    assert.ok(drawRange.count>0&&drawRange.count<=index.count)
    assert.ok(index.array.subarray(0,drawRange.count).every(k=>k<buffer.count))
    assert.ok(buffer.array.every(Number.isFinite))
  }
  fx.clear()
  assert.equal(geometryRef.drawRange.count,0)
  fx.dispose()
})

test('the live simulation drives all ten discharge and impact sequences in cockpit view',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera()
  const fx=effects(scene)
  for(let weapon=1;weapon<=10;weapon++){
    const state=createMatch(null,.63)
    const [me,,,,,foe]=state.players
    for(const p of state.players){
      p.invuln=0
      if(p!==me&&p!==foe){p.hp=0;p.respawn=3}
    }
    Object.assign(me,{x:0,y:0,z:4,weapon,sp:100})
    Object.assign(foe,{x:0,y:0,z:weapon===1?1:-14})
    camera.position.set(0,2.5,4)
    const controls=state.players.map(()=>({}))
    const events=[]
    for(let i=0;i<25;i++){
      controls[0]={weapon,yaw:0,pitch:0,fire:i===0}
      step(state,controls)
      const queue=state.events.splice(0)
      events.push(...queue)
      fx.update(state,queue,me,1/30,i/30,camera,true,{windX:8,windZ:-2,night:.7})
      for(const mesh of scene.children){
        if(!mesh.visible||mesh.isInstancedMesh)continue
        const data=mesh.geometry.attributes.position.data
        assert.ok(data.array.subarray(0,data.updateRanges[0].count).every(Number.isFinite))
        if(mesh.material.uniforms.cockpit)assert.equal(mesh.material.uniforms.cockpit.value,1)
      }
    }
    if(weapon===3)assert.ok(events.some(e=>e.type==='overdrive'&&e.weapon===3),'slot 3 overdrive')
    else assert.ok(events.some(e=>e.type==='hit'&&e.weapon===weapon),'slot '+weapon)
    fx.clear()
  }
  fx.dispose()
})

test('a delayed volley arriving with its hit terminates on the reported armour',()=>{
  const {players,frame,geometry,fx}=setup()
  Object.assign(players[5],{x:22,y:2,z:-14})
  const salvo={...event('missile'),weapon:6,x:0,z:-12}
  const hit={...salvo,type:'hit',z:-10}
  frame([salvo,hit])
  const g=geometry(),p=g.attributes.position
  let tips=0
  for(let i=2;i<g.drawRange.count/6*4;i+=4){
    if(Math.abs(p.getX(i))<.001&&Math.abs(p.getY(i)-1.6)<.001&&Math.abs(p.getZ(i)+9.04)<.001)tips++
  }
  assert.ok(tips>=8)
  fx.dispose()
})
