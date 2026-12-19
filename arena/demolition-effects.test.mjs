import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { demolitionEffects } from './demolition-effects.mjs'
import { fragments,limits } from './demolition-effects-body.mjs'
import { chunkById,firstStructure,applyDamage } from './destruction.mjs'
import { createMatch,step } from './sim.mjs'
import { surface } from './fx-impacts.mjs'
import { effects } from './effects.mjs'

function setup(){
  const scene=new Scene(),camera=new PerspectiveCamera(),fx=demolitionEffects(scene)
  const state=createMatch('flight',.34),me=state.players[0]
  const yaw=Math.PI
  Object.assign(me,{x:-151,y:9.2,z:113,yaw})
  camera.position.set(-154,14,103)
  let t=0
  function shoot(tick,weapon=8){
    for(let j=0;j<=tick;j++){
      if(j===54)me.x=-146
      state.events=[]
      step(state,[{weapon,fire:true,yaw}])
    }
    return state.events
  }
  function update(events=[],frames=1,reduced=false){
    for(let i=0;i<frames;i++){
      t+=1/60
      fx.update(state,i?[]:events,me,1/60,t,camera,false,undefined,reduced)
    }
  }
  const group=name=>scene.getObjectByName(name==='dust'?'Masonry dust':'Falling '+name).geometry
  const count=name=>group(name).instanceCount
  return {scene,camera,fx,me,state,shoot,update,group,count}
}

test('an unseated street light and arm descend with a lost span in the existing aggregate draw',()=>{
  const {fx,state,update,camera,group}=setup()
  const deck=chunkById(200910),lamp=chunkById(211418)
  camera.position.set(lamp.x+4,lamp.y+3,lamp.z+5)
  state.damageChunks=[[deck.id,deck.hp]]
  const {center,span}=group('stone').attributes
  const items=()=>Array.from({length:group('stone').instanceCount},(_,i)=>i).filter(i=>center.getW(i)< -2)
  update([{type:'fracture',target:deck.id,id:0,x:deck.x,y:deck.y,z:deck.z,weapon:4,amount:deck.hp,blocked:0}])
  assert.equal(items().length,2)
  const pole=()=>items().find(i=>span.getY(i)>1.5)
  const original=center.getY(pole())
  assert.ok(Math.abs(original-lamp.y)<.1)
  update([],10)
  assert.ok(center.getY(pole())<original-.1)
  fx.dispose()
})

test('a rifle strike sheds glass and stone while the floor remains supported',()=>{
  const {fx,shoot,state,update,count}=setup()
  const events=shoot(0,2)
  assert.ok(events.some(e=>e.type==='fracture'&&e.blocked))
  const copy=structuredClone(state)
  update(events,10)
  assert.ok(count('stone')&&count('glass')&&count('dust'))
  assert.equal(count('wall')+count('tower'),0)
  assert.deepEqual(structuredClone(state),copy)
  fx.dispose()
})

test('a breach throws torn curtain wall panels before upper floors lose support',()=>{
  const {fx,shoot,update,group,count}=setup()
  update(shoot(9),2)
  assert.ok(count('wall')>1)
  assert.equal(count('tower'),0)
  const {turn,surface}=group('wall').attributes
  assert.ok(surface.array.includes(2),'attached steel')
  const angle=turn.getW(0)
  update([],24)
  assert.notEqual(turn.getW(0),angle)
  fx.dispose()
})

test('the authority produces a sampled full-height progressive collapse and settled dust',()=>{
  const {scene,camera,fx,state,shoot,update,group,count}=setup()
  camera.position.set(-170,32,39)
  const events=shoot(79)
  const dependent=events.filter(e=>e.type==='fracture'&&!e.amount)
  assert.ok(dependent.length>1)
  assert.ok(state.damageChunks.length>dependent.length)
  update(events,1)
  const tower=group('tower')
  assert.ok(tower.instanceCount>1)
  const top=tower.instanceCount-1
  const {center}=tower.attributes
  const x=center.getX(top),z=center.getZ(top),y=center.getY(top)
  update([],35)
  assert.ok(Math.hypot(x-center.getX(top),z-center.getZ(top))>2)
  assert.ok(center.getY(top)<y)
  update([],185)
  assert.equal(count('tower'),0)
  assert.ok(count('dust')>0)
  update([],210)
  assert.ok(scene.children.every(m=>!m.visible))
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('unverified failure cues cannot reconstruct a solid tower in a supported district',()=>{
  const {fx,shoot,update,state,count}=setup()
  const events=shoot(79)
  state.damageChunks=[]
  update(events,7)
  assert.equal(count('tower'),0)
  fx.dispose()
})

test('caps, finite buffers and cleanup hold for concurrent collapses and invalid events',()=>{
  const {scene,camera,fx,shoot,update,count}=setup()
  const events=shoot(79)
  camera.position.set(-153,31,72)
  const pool=scene.children.map(o=>o.geometry.attributes.center.data.array)
  const burst=Array.from({length:8},()=>events).flat()
  for(let i=0;i<9;i++)update(burst,3)
  for(const [key,limit] of Object.entries(limits))assert.ok(count(key)<=limit)
  scene.children.forEach((mesh,i)=>{
    const {attributes,instanceCount}=mesh.geometry
    const {data}=attributes.center
    assert.ok(instanceCount>0&&instanceCount<=data.count)
    assert.equal(pool[i],data.array)
    assert.equal(data.updateRanges.length,1)
    assert.equal(data.updateRanges[0].count,instanceCount*data.stride)
    assert.ok(data.array.every(Number.isFinite))
  })
  fx.clear()
  const fracture=events.find(e=>e.type==='fracture')
  update([{...fracture,x:NaN},{...fracture,target:0},{...fracture,z:8000}])
  assert.ok(scene.children.every(m=>!m.visible))
  fx.dispose()
})

test('quality and reduced motion bound secondary debris while keeping damage cues',()=>{
  const {fx,shoot,update,count}=setup()
  const events=shoot(9)
  update(events,7)
  const full=count('glass')+count('stone')
  fx.clear()
  fx.setQuality(0)
  update(events,7)
  const low=count('glass')+count('stone')
  assert.ok(low>0&&low<full)
  update(events,7,true)
  assert.ok(count('dust')>0)
  assert.equal(count('wall')+count('tower'),0)
  assert.ok(count('glass')+count('stone')<low)
  fx.dispose()
})

test('a tumbling section contacts the deck, bounces, then sleeps flat',()=>{
  const camera=new PerspectiveCamera()
  camera.position.set(0,10,13)
  const group={data:new Float32Array(limits.wall*12),upload(){}}
  const system=fragments('wall',group)
  const b=system.take(712,0,5)
  b.p.set(0,6,0)
  b.v.set(1,0,0)
  b.size.set(1.4,1.2,.2)
  b.axis.set(1,0,0)
  b.spin=4
  let impacts=0,up=false
  for(let i=0;i<110;i++){
    system.update(1/60,[],false,camera,false,()=>{impacts++},()=>{})
    if(b.bounces&&b.v.y>0)up=true
    assert.ok(b.p.y>.099)
  }
  assert.equal(impacts,1)
  assert.ok(up&&b.asleep)
  assert.ok(Math.abs(b.p.y-.1)<.001)
})

test('burn decals track real interior walls, disappear on a break and stay clear of tunnels',()=>{
  const from=new Vector3(-151,19,90),end=new Vector3(-151,19,150)
  const state={damageChunks:[]}
  const entry=firstStructure(from,end,[])
  function contact(point,breaking){
    const e={to:new Vector3().copy(point),body:from,surface:true,normal:new Vector3()}
    surface(e,state.damageChunks,breaking)
    return e
  }
  assert.ok(contact(entry).markLimit>0)
  applyDamage(state,entry.id,chunkById(entry.id).hp)
  assert.equal(contact(entry).surface,false)
  const blast=contact(entry,true)
  assert.ok(blast.surface&&blast.markLimit===0)
  const back=firstStructure(from,end,state.damageChunks)
  assert.ok(back.z>entry.z)
  const rear=contact(back)
  assert.ok(rear.surface&&rear.markLimit>0)
  assert.equal(rear.normal.z,-1)
  applyDamage(state,back.id,chunkById(back.id).hp)
  assert.equal(contact(back).surface,false)
})

test('glass drag and gravity converge to the same flight on 30 and 120 Hz displays',()=>{
  function trajectory(rate){
    const camera=new PerspectiveCamera()
    camera.position.set(0,11,9)
    const group={data:new Float32Array(limits.glass*12),upload(){}}
    const system=fragments('glass',group)
    const b=system.take(61,0,3)
    b.p.set(0,32,0)
    b.v.set(2,1.4,-3)
    b.size.set(.2,.25,.006)
    b.axis.set(1,0,0)
    b.spin=12
    for(let i=0;i<rate;i++)system.update(1/rate,[],false,camera,false,()=>{},()=>{})
    return b.p
  }
  assert.ok(trajectory(30).distanceTo(trajectory(120))<.00001)
})

test('cockpit overdraw stays bounded for simultaneous nearby hits',()=>{
  const {fx,camera,state,me,shoot,group}=setup()
  const events=shoot(9)
  camera.position.set(me.x,me.y+1.6,me.z)
  const queue=Array.from({length:9},()=>events).flat()
  for(let i=0;i<21;i++){
    fx.update(state,i===0?queue:[],me,1/60,i/60,camera,true)
  }
  const {attributes,instanceCount}=group('dust')
  const {phase,center,extent}=attributes
  const pos=new Vector3()
  let area=0
  for(let i=0;i<instanceCount;i++){
    if(phase.getX(i)<0)continue
    pos.fromBufferAttribute(center,i)
    const scale=camera.projectionMatrix.elements[5]/pos.distanceTo(camera.position)
    area+=extent.getX(i)*extent.getY(i)*scale*scale/camera.aspect
  }
  assert.ok(area>0&&area<3.001)
  fx.dispose()
})

test('a missile crosses an opened deck barrier and reaches the target armour',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),fx=effects(scene)
  camera.position.set(0,5,8)
  const players=Array.from({length:2},(_,id)=>({
    id,team:id,x:id*24,y:0,z:0,hp:420,shield:0,invuln:0,yaw:0,vx:0,vy:0,vz:0
  }))
  const state={players,damageChunks:[]},me=players[0]
  const missile={type:'missile',weapon:3,id:0,target:1,x:24,y:1.6,z:0}
  const barrier=firstStructure({x:0,y:1.6,z:0},missile,[])
  function arrivedAt(x){
    fx.clear()
    fx.update(state,[missile],me,.016,.016,camera)
    fx.update(state,[],me,.24,.256,camera)
    const g=scene.getObjectByName('Combat embers').geometry
    const p=g.attributes.position
    for(let k=0;k<g.drawRange.count/6*4;k+=4){
      if(Math.hypot(x-p.getX(k),1.6-p.getY(k),p.getZ(k))<.01)return true
    }
    return false
  }
  assert.ok(arrivedAt(barrier.x))
  applyDamage(state,barrier.id,chunkById(barrier.id).hp)
  assert.ok(!arrivedAt(barrier.x))
  assert.ok(arrivedAt(missile.x-.96))
  fx.dispose()
})

test('a lower-floor collapse never recreates already fallen storeys above it',()=>{
  const {fx,shoot,update,count,group}=setup()
  const events=shoot(79)
  const first=events.find(e=>e.type==='fracture'&&!e.amount)
  update([first])
  const tier=group('tower')
  assert.equal(count('tower'),1)
  assert.ok(Math.abs(tier.attributes.center.getY(0)-first.y)<.001)
  assert.ok(Math.abs(tier.attributes.turn.getY(0))>.1,'retained surveyed landmark bearing')
  fx.dispose()
})

test('falling IFC sections preserve the original roof and defer secondary cladding',()=>{
  const {fx,shoot,camera,update,group,count}=setup()
  camera.position.set(-178,39,27.6)
  const events=shoot(79).filter(e=>e.type==='fracture'&&!e.amount)
  update(events)
  const tower=group('tower')
  const {profile,center,span}=tower.attributes
  assert.ok(tower.instanceCount>1)
  for(let i=0;i<tower.instanceCount;i++){
    assert.equal(profile.getX(i),1)
    if(i)assert.equal(profile.getY(i),profile.getZ(i-1))
    const height=profile.getZ(i)-profile.getY(i)
    assert.ok(Math.abs(81.4*height-span.getY(i))<1e-4)
    assert.ok(Math.abs(center.getY(i)+span.getY(i)*.5-81.4*profile.getZ(i))<1e-4)
  }
  assert.equal(profile.getZ(tower.instanceCount-1),1)
  assert.equal(count('wall'),0)
  update([],32)
  assert.ok(count('wall')>1)
  fx.dispose()
})
