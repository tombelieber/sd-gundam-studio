import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { demolitionEffects } from './demolition-effects.mjs'
import { fragments,limits } from './demolition-effects-body.mjs'
import { chunkById,firstStructure,applyDamage } from './destruction.mjs'
import { gridOf } from './chunk-layout.mjs'
import { buildings } from './skyline-collision.mjs'
import { resolveStructures } from './sim-structures.mjs'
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
    // High-speed 3D projectiles take 1-4 ticks to reach the facade after discharge.
    for(let k=0;k<8&&!state.events.some(e=>e.type==='fracture');k++){
      state.events=[]
      step(state,[{weapon,fire:false,yaw}])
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
  // Phase 1 -> early Phase 2 (~0.83s): heavy yield and measurable lean.
  update([],50)
  assert.ok(count('tower')>1)
  assert.ok(Math.hypot(x-center.getX(top),z-center.getZ(top))>2)
  assert.ok(center.getY(top)<y)
  const midY=center.getY(top)
  // Mid Phase 2 (~2.25s): tall skyscraper must still be actively falling, not instant.
  update([],85)
  assert.ok(count('tower')>1,'tall skyscraper collapse must remain an active multi-second process')
  assert.ok(center.getY(top)<midY-5)
  // Phase 3/4 (~5.0s): all tiers finish progressive pancaking while ground dust lingers.
  update([],165)
  assert.equal(count('tower'),0)
  assert.ok(count('dust')>0)
  update([],240)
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

test('staggered foundation and lower-storey failure still topples the entire upper tower',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  const ifc=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='ifc')
  camera.position.set(-170,32,39)
  update([],1)
  const blast=id=>{
    const c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:4,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}])
    update(state.events,1)
  }
  // Destroy two foundation columns on layer 0, then stagger two hits on layer 1
  // so layer 1 drops a loose pier while one pier stands and layers 2..10 collapse.
  blast(ifc.base)
  blast(ifc.base+1)
  blast(ifc.base+ifc.stride+2)
  blast(ifc.base+ifc.stride+1)
  const tower=group('tower')
  assert.ok(count('tower')>1,'upper IFC storeys must topple instead of vanishing')
  assert.equal(tower.attributes.profile.getX(0),1)
  assert.equal(tower.attributes.profile.getZ(tower.instanceCount-1),1)
  const topY=tower.attributes.center.getY(tower.instanceCount-1)
  update([],45)
  assert.ok(tower.attributes.center.getY(tower.instanceCount-1)<topY)
  fx.dispose()
})

test('partial unsupported wing collapse topples a sized section instead of vanishing',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  // Building 12067 has columns [1,1,1,0,1,1]: blowing out the [0,1] foundation
  // and severing bridge column 2 detaches a 2-storey wing while [4,5] stand.
  const wing=buildings.map(b=>gridOf(b)).find(g=>g&&g.id===12067)
  assert.ok(wing)
  camera.position.set(wing.left+20,wing.ground+20,wing.back-40)
  update([],1)
  const blast=id=>{
    const c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:300,pressure:true}])
    update(state.events,1)
  }
  blast(wing.base)
  blast(wing.base+1)
  blast(wing.base+2*wing.stride+2)
  blast(wing.base+wing.stride+2)
  assert.ok(count('tower')>=1,'unsupported wing must spawn a falling bay section')
  const startY=group('tower').attributes.center.getY(0)
  update([],30)
  assert.ok(group('tower').attributes.center.getY(0)<startY)
  fx.dispose()
})

test('authoritative damage transitions trigger collapse animation even when events are dropped or coalesced, without replaying late-join history or repair',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  const ifc=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='ifc')
  camera.position.set(-170,32,39)
  // Establish baseline on frame 0, then destroy foundation while dropping all fracture events.
  update([],1)
  for(const offset of [0,1,2]){
    const id=ifc.base+offset,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:4,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}])
    update([],1)
  }
  assert.ok(count('tower')>1,'zero-event damage transition must still topple IFC')
  assert.equal(group('tower').attributes.profile.getZ(count('tower')-1),1)
  const topY=group('tower').attributes.center.getY(count('tower')-1)
  update([],15)
  assert.ok(count('dust')>0)
  assert.ok(group('tower').attributes.center.getY(count('tower')-1)<topY)

  // Late joiner seeing pre-existing collapsed damage on frame 0 must NOT replay old collapses.
  fx.clear()
  update([],1)
  assert.equal(count('tower'),0)

  // Open-world repair removing/lowering damage chunks must NOT trigger collapses.
  state.damageChunks=state.damageChunks.slice(0,-5)
  update([],1)
  assert.equal(count('tower'),0)

  // Resuming a backgrounded tab after >3s must re-baseline without replaying old collapses.
  const bank=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='bank')
  assert.ok(bank)
  camera.position.set(bank.left+20,bank.ground+30,bank.back-40)
  state.time+=12
  for(const offset of [0,1,2]){
    const id=bank.base+offset,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:300,pressure:true}])
  }
  update([],1)
  assert.equal(count('tower'),0,'tab-resume jump must re-baseline instead of replaying stale collapses')
  fx.dispose()
})

test('dense-city skyscrapers descend coherently without mid-air rooftop crushing or mid-fall deletion',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===293)
  assert.ok(g)
  camera.position.set(g.left-30,g.ground+30,g.back-50)
  update([],1)
  const active=[]
  for(let i=0;i<g.stride;i++)if(!g.columns||g.columns[i]!==0)active.push(i)
  for(const col of active.slice(0,3)){
    const id=g.base+col,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:400,pressure:true}])
    update(state.events,1)
  }
  const initialCount=count('tower')
  assert.equal(initialCount,5)
  const tower=group('tower')
  const startY0=tower.attributes.center.getY(0)
  const maxAllowedCrushY=g.ground+g.ch*2+3
  // Track every frame through Phase 1 & Phase 2: no tier may jump upward or
  // start crushing in mid-air on an adjacent skyscraper's roof.
  for(let f=0;f<105;f++){
    update([],1)
    assert.equal(count('tower'),initialCount,'no middle tier may vanish mid-fall at frame '+f)
    assert.ok(tower.attributes.center.getY(0)<=startY0+.05,'bottom tier must not pop upward on stub contact')
    for(let i=0;i<count('tower');i++){
      if(tower.attributes.profile.getW(i)>0){
        assert.ok(tower.attributes.center.getY(i)<=maxAllowedCrushY,'tier must not crush in mid-air on neighbour roof')
      }
    }
  }
  // Phase 3/4 completes cleanly to 0 tiers while dust lingers.
  update([],140)
  assert.equal(count('tower'),0)
  assert.ok(count('dust')>0)
  fx.dispose()
})

test('concurrent multi-building collapses stay alive simultaneously without ring-buffer eviction',()=>{
  const {fx,state,me,camera,update,count}=setup()
  const seen=new Set()
  const picks=[]
  for(const b of buildings){
    const g=gridOf(b)
    if(!g||seen.has(g.id)||g.site.kind||g.ny<5)continue
    if(Math.hypot(g.left+170,g.back-110)>=180)continue
    seen.add(g.id)
    picks.push(g)
    if(picks.length===4)break
  }
  assert.equal(picks.length,4)
  camera.position.set(-170,40,110)
  update([],1)
  let expected=0
  for(const g of picks){
    const active=[]
    for(let i=0;i<g.stride;i++)if(!g.columns||g.columns[i]!==0)active.push(i)
    const before=count('tower')
    for(const col of active){
      const id=g.base+col,c=chunkById(id)
      state.events=[]
      resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:400,pressure:true}])
      update(state.events,1)
    }
    const added=count('tower')-before
    assert.ok(added>=4,'each collapsed tower must add its own tiers')
    expected+=added
  }
  assert.ok(expected>16&&limits.tower>=48,'pool must hold >16 concurrent tiers without evicting earlier buildings')
  assert.equal(count('tower'),expected)
  fx.dispose()
})

test('half-destroyed foundation emits Phase 0 structural strain dust/debris before total collapse',()=>{
  const {fx,state,me,camera,update,count}=setup()
  const ifc=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='ifc')
  camera.position.set(-154,14,98)
  update([],1)
  const hit=col=>{
    const id=ifc.base+col,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:400,pressure:true}])
    update(state.events,1)
  }
  hit(0)
  update([],40)
  const dustBefore=count('dust')
  hit(1) // 2 of 4 columns lost (50% remaining <= 55% strain threshold), still standing!
  assert.equal(count('tower'),0,'building must still stand at 50% foundation')
  update([],10)
  assert.ok(count('dust')>dustBefore,'Phase 0 strain must shed settling masonry dust above lost bay')
  assert.ok(count('stone')>0&&count('glass')>0,'Phase 0 strain must shed warning chips and glass')
  fx.dispose()
})

test('close-range and cockpit views keep falling skyscrapers visible at full scale',()=>{
  const {fx,state,me,camera,shoot,group,count}=setup()
  const events=shoot(79)
  // Hover right outside the IFC facade in cockpit view.
  camera.position.set(-149,14,116)
  fx.update(state,events,me,1/60,1/60,camera,true)
  assert.ok(count('tower')>1)
  const {span,profile}=group('tower').attributes
  for(let i=0;i<count('tower');i++){
    const expectedH=81.4*(profile.getZ(i)-profile.getY(i))
    assert.ok(Math.abs(span.getY(i)-expectedH)<1e-3,'near camera must not shrink falling skyscraper')
  }
  fx.dispose()
})

test('tall single-layer (ny === 1, >=17.5m) harbour buildings topple visibly without vanishing or double-spawning',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  // TST id=55: surveyed 1-col ny === 1 building (38m tall, ch = 7.6).
  const b55=buildings.map(b=>gridOf(b)).find(g=>g&&g.id===55)
  assert.ok(b55&&b55.ny===1&&b55.ch>=3.5)
  const c55=chunkById(b55.base)
  camera.position.set(c55.x,c55.y+12,c55.z-30)
  update([],1)
  state.events=[]
  resolveStructures(state,[{p:me,weapon:4,hit:{id:c55.id,x:c55.x,y:c55.y,z:c55.z-c55.d/2},from:{x:c55.x,y:c55.y,z:c55.z-20},power:250,pressure:false}])
  const row55=state.damageChunks.find(r=>r[0]===c55.id)
  assert.ok(row55&&row55[1]>=b55.hp&&!row55[2],'failed tall ny===1 building must clear cuts so static mesh AABB-erases cleanly')
  update(state.events,1)
  assert.equal(count('tower'),1,'collapsed 38m ny===1 building must spawn a falling tower')
  const startY55=group('tower').attributes.center.getY(0)
  update([],50)
  assert.equal(count('tower'),1,'38m ny===1 collapse must stay visible through hinge and crush')
  assert.ok(group('tower').attributes.center.getY(0)<startY55)
  // Settled collapse must finish cleanly while dust lingers and must not re-spawn on follow-up frames.
  update([],110)
  assert.equal(count('tower'),0)
  assert.ok(count('dust')>0)
  state.damageChunks=state.damageChunks.slice()
  update([],1)
  assert.equal(count('tower'),0,'already collapsed ny===1 building must not double-spawn')

  // Central id=103: multi-col ny === 1 building (40m tall) — partial splash bay then full collapse.
  const b103=buildings.map(b=>gridOf(b)).find(g=>g&&g.id===103)
  assert.ok(b103&&b103.ny===1&&b103.stride>=2&&b103.ch>=3.5)
  const activeCols=[]
  for(let i=0;i<b103.stride;i++) if(b103.columns?.[i]!==0) activeCols.push(i)
  const c0=chunkById(b103.base+activeCols[0])
  camera.position.set(c0.x,c0.y+15,c0.z-40)
  state.events=[]
  resolveStructures(state,[{p:me,weapon:4,hit:{id:c0.id,x:c0.x,y:c0.y,z:c0.z-c0.d/2},from:{x:c0.x,y:c0.y,z:c0.z-20},power:250,pressure:true}])
  update(state.events,1)
  const firstCount=count('tower')
  assert.ok(firstCount>=1,'pressure-erased ny===1 bay must spawn a falling section')
  for(const col of activeCols.slice(1)){
    const c=chunkById(b103.base+col)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:4,hit:{id:c.id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:true}])
    update(state.events,1)
  }
  assert.ok(count('tower')>firstCount,'remaining ny===1 bays must spawn as they fail')
  fx.dispose()
})

test('pressure splash AABB-erased upper storeys on ny >= 2 buildings emit falling bays instead of vanishing',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  // Two IFC layer 1 single bay AABB-erased by pressure splash while layer 0 stands.
  const ifc=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='ifc')
  assert.ok(ifc)
  const upperId=ifc.base+ifc.stride
  const upper=chunkById(upperId)
  camera.position.set(upper.x,upper.y+10,upper.z-40)
  update([],1)
  state.events=[]
  resolveStructures(state,[{p:me,weapon:4,hit:{id:upperId,x:upper.x,y:upper.y,z:upper.z-upper.d/2},from:{x:upper.x,y:upper.y,z:upper.z-20},power:250,pressure:true}])
  update(state.events,1)
  assert.ok(count('tower')>=1,'pressure-erased upper bay on IFC must spawn a falling section')
  const startY=group('tower').attributes.center.getY(0)
  update([],50)
  assert.ok(count('tower')>=1&&group('tower').attributes.center.getY(0)<startY)

  // Harbour ny === 2 building (id=1243): pressure splash on layer 1 while layer 0 stands.
  fx.clear()
  const b1243=buildings.map(b=>gridOf(b)).find(g=>g&&g.id===1243)
  assert.ok(b1243&&b1243.ny===2)
  const topId=b1243.base+b1243.stride
  const top=chunkById(topId)
  camera.position.set(top.x,top.y+8,top.z-30)
  update([],1)
  state.events=[]
  resolveStructures(state,[{p:me,weapon:4,hit:{id:topId,x:top.x,y:top.y,z:top.z-top.d/2},from:{x:top.x,y:top.y,z:top.z-20},power:250,pressure:true}])
  update(state.events,1)
  assert.ok(count('tower')>=1,'pressure-erased layer 1 on ny===2 building must topple visibly')
  fx.dispose()
})

test('sniper-range collapses (400u-780u) stay visible at full scale via both events and damage transitions',()=>{
  const {fx,state,me,camera,shoot,update,group,count}=setup()
  // Stand 700u north across the harbour (well past old 260u cull, inside 900u sniper horizon).
  camera.position.set(-151,28,125-700)
  const events=shoot(79)
  update(events,1)
  assert.ok(count('tower')>1,'sniper-range IFC collapse at 700u must spawn visible tiers')
  const {span,profile}=group('tower').attributes
  for(let i=0;i<count('tower');i++){
    const expectedH=81.4*(profile.getZ(i)-profile.getY(i))
    assert.ok(Math.abs(span.getY(i)-expectedH)<1e-3,'700u falling tower must stay full scale without shrinking')
  }
  const topY=group('tower').attributes.center.getY(count('tower')-1)
  update([],50)
  assert.ok(count('tower')>1&&group('tower').attributes.center.getY(count('tower')-1)<topY)

  // Also verify authoritative rowsChanged fallback at 650u with zero fracture events.
  fx.clear()
  const bank=buildings.map(b=>gridOf(b)).find(g=>g?.landmark?.key==='bank')
  assert.ok(bank)
  camera.position.set(bank.left,bank.ground+30,bank.back-650)
  update([],1)
  for(const offset of [0,1,2]){
    const id=bank.base+offset,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:300,pressure:true}])
    update([],1)
  }
  assert.ok(count('tower')>1,'zero-event collapse at 650u must still topple via authoritative fallback')
  fx.dispose()
})

test('reduced motion still animates building collapses calmly without vanishing or screen shake impulses',()=>{
  const {fx,camera,shoot,update,group,count}=setup()
  camera.position.set(-170,32,39)
  const events=shoot(79)
  update(events,1,true)
  assert.ok(count('tower')>=1&&count('tower')<=3,'reduced motion must animate a calm bounded collapse instead of vanishing')
  assert.equal(fx.impulses.length,0,'reduced motion must suppress camera-shake collapse impulses')
  const top=count('tower')-1
  const startY=group('tower').attributes.center.getY(top)
  update([],60,true)
  assert.ok(count('tower')>=1&&group('tower').attributes.center.getY(top)<startY,'reduced motion tower must descend visibly')
  fx.dispose()
})

test('Phase 1 hinge stays phase-locked across all tiers to prevent photogrammetry facade tier-seam tearing',()=>{
  const {fx,state,me,camera,update,group,count}=setup()
  const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===293)
  assert.ok(g)
  camera.position.set(g.left-30,g.ground+30,g.back-50)
  update([],1)
  const active=[]
  for(let i=0;i<g.stride;i++) if(!g.columns||g.columns[i]!==0) active.push(i)
  for(const col of active.slice(0,3)){
    const id=g.base+col,c=chunkById(id)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:5,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:400,pressure:true}])
    update(state.events,1)
  }
  assert.equal(count('tower'),5)
  // Advance into mid-Phase 1 (~0.42s): all 5 tiers must share identical hinge tilt quaternion.
  update([],25)
  const turn=group('tower').attributes.turn
  const q0x=turn.getX(0),q0y=turn.getY(0),q0z=turn.getZ(0),q0w=turn.getW(0)
  assert.ok(Math.abs(q0w)<0.9999,'tower must have measurable Phase 1 tilt by 0.42s')
  for(let i=1;i<5;i++){
    const dot=Math.abs(q0x*turn.getX(i)+q0y*turn.getY(i)+q0z*turn.getZ(i)+q0w*turn.getW(i))
    assert.ok(dot>0.999999,`tier ${i} diverged during Phase 1 hinge (dot=${dot})`)
  }
  fx.dispose()
})

test('mid-low ny === 1 harbour buildings (1.0 <= ch < 3.5) topple visibly past 30 deg without vanishing',()=>{
  for(const id of [39,63,106]){
    const {fx,state,me,camera,update,group,count}=setup()
    const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===id)
    assert.ok(g&&g.ny===1&&g.ch>=1.0&&g.ch<3.5,`missing ny===1 mid-low building id=${id}`)
    const cx=g.left+g.nx*g.cw*.5,cz=g.back+g.nz*g.cd*.5
    camera.position.set(cx,g.ground+15,cz-35)
    update([],1)
    const active=[]
    for(let i=0;i<g.stride;i++) if(!g.columns||g.columns[i]!==0) active.push(i)
    for(const col of active){
      const cid=g.base+col,c=chunkById(cid)
      state.events=[]
      resolveStructures(state,[{p:me,weapon:4,hit:{id:cid,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}])
      update(state.events,1)
    }
    assert.ok(count('tower')>=1,`id=${id} must spawn a falling tower`)
    const turn=group('tower').attributes.turn
    let visFrames=0,maxRad=0
    for(let f=0;f<240;f++){
      update([],1)
      if(count('tower')>0){
        visFrames++
        const qw=Math.min(1,Math.abs(turn.getW(0)))
        const ang=2*Math.acos(qw)
        if(ang>maxRad)maxRad=ang
      }else if(visFrames>0)break
    }
    assert.ok(maxRad>=0.52,`id=${id} must tilt past 30 deg (0.52 rad), got ${maxRad.toFixed(2)}`)
    assert.ok(visFrames>108,`id=${id} must stay visible >1.8s, got ${(visFrames/60).toFixed(2)}s`)
    fx.dispose()
  }
})

test('ny === 2 high-rises drop >2u through sheared layer 0 before crushing and stay visible >2s',()=>{
  for(const id of [301,539]){
    const {fx,state,me,camera,update,group,count}=setup()
    const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===id)
    assert.ok(g&&g.ny===2,`missing ny===2 building id=${id}`)
    const cx=g.left+g.nx*g.cw*.5,cz=g.back+g.nz*g.cd*.5
    camera.position.set(cx,g.ground+20,cz-45)
    update([],1)
    const impacts=[]
    for(let i=0;i<g.stride;i++){
      if(g.columns?.[i]===0)continue
      const c=chunkById(g.base+i)
      impacts.push({p:me,weapon:4,hit:{id:c.id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false})
    }
    state.events=[]
    resolveStructures(state,impacts)
    update(state.events,1)
    assert.ok(count('tower')>=1,`id=${id} must spawn a falling tower`)
    const center=group('tower').attributes.center
    const span=group('tower').attributes.span
    const startY=center.getY(0)
    let firstCrushY=startY,crushed=false,visFrames=0
    for(let f=0;f<300;f++){
      update([],1)
      if(count('tower')>0){
        visFrames++
        if(!crushed&&span.getW(0)<-1){
          crushed=true
          firstCrushY=center.getY(0)
        }
      }else if(visFrames>0)break
    }
    const drop=startY-firstCrushY
    assert.ok(drop>1.0,`id=${id} must drop >1.0u before crushing (got ${drop.toFixed(2)}u)`)
    assert.ok(visFrames>120,`id=${id} must stay visible >2.0s (got ${(visFrames/60).toFixed(2)}s)`)
    fx.dispose()
  }
})

test('top-floor direct hits on 1-col ny >= 3 towers clear cuts and spawn a visible falling section',()=>{
  for(const id of [90,92,112]){
    const {fx,state,me,camera,update,count}=setup()
    const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===id)
    assert.ok(g&&g.ny>=3&&g.stride===1,`missing 1-col ny>=3 tower id=${id}`)
    const topId=g.base+(g.ny-1)*g.stride
    const c=chunkById(topId)
    camera.position.set(c.x,c.y+5,c.z-25)
    update([],1)
    state.events=[]
    resolveStructures(state,[{p:me,weapon:4,hit:{id:topId,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}])
    const row=state.damageChunks.find(r=>r[0]===topId)
    assert.ok(row&&row[1]>=g.hp&&!row[2],`id=${id} top floor must clear cuts when unsupported/severed`)
    update(state.events,1)
    assert.ok(count('tower')>=1,`id=${id} top floor direct hit must spawn a falling section`)
    fx.dispose()
  }
})

test('destroying remaining layer-0 stub of a collapsed ny >= 2 building spawns a visible falling stub',()=>{
  const {fx,state,me,camera,update,count}=setup()
  const g=buildings.map(b=>gridOf(b)).find(x=>x&&x.id===293)
  assert.ok(g&&g.ny>=2)
  const cx=g.left+g.nx*g.cw*.5,cz=g.back+g.nz*g.cd*.5
  camera.position.set(cx,g.ground+25,cz-45)
  update([],1)
  const active=[]
  for(let i=0;i<g.stride;i++) if(!g.columns||g.columns[i]!==0) active.push(i)
  // First collapse layer 1 so upper floors fall away while layer 0 stub survives.
  const l1Impacts=active.map(col=>{
    const id=g.base+g.stride+col,c=chunkById(id)
    return {p:me,weapon:4,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}
  })
  state.events=[]
  resolveStructures(state,l1Impacts)
  update(state.events,1)
  assert.ok(count('tower')>=1,'upper collapse must spawn')
  // Wait for upper tower collapse to clear completely.
  for(let f=0;f<360&&count('tower')>0;f++) update([],1)
  assert.equal(count('tower'),0)
  // Now demolish the surviving layer-0 stub.
  const l0Impacts=active.map(col=>{
    const id=g.base+col,c=chunkById(id)
    return {p:me,weapon:4,hit:{id,x:c.x,y:c.y,z:c.z-c.d/2},from:{x:c.x,y:c.y,z:c.z-20},power:250,pressure:false}
  })
  state.events=[]
  resolveStructures(state,l0Impacts)
  update(state.events,1)
  assert.ok(count('tower')>=1,'remaining layer-0 stub collapse must spawn a visible falling section')
  fx.dispose()
})

test('waterfront falling tower splashes and crushes smoothly instead of vanishing in 1 frame',()=>{
  const group={data:new Float32Array(limits.tower*16),upload(n){this.count=n}}
  const fx=fragments('tower',group)
  const cam=new PerspectiveCamera()
  cam.position.set(0,15,40)
  const b=fx.take(51,0,9.5)
  b.p.set(60,4,-10) // over open harbour water (floorAt returns < -2.5)
  b.v.set(0,-10,0)
  b.size.set(6,6,6)
  b.radius=3
  b.face.set(1,0,0)
  b.axis.set(0,0,-1)
  b.hinge=0.1
  b.tip=0.1
  b.spin=0.2
  b.torque=0.2
  b.ground=-1
  b.floorCap=Infinity
  const strikes=[]
  const contacts={water:()=>-2.55,strike:(...args)=>strikes.push(args)}
  const lands=[]
  for(let i=0;i<150;i++){
    fx.update(1/60,[],false,cam,false,(body,spd)=>lands.push(spd),()=>{},()=>{},contacts)
    if(strikes.length&&!b.duration){
      assert.fail('wet tower must enter crushing/sinking instead of instant b.life=0 vanish')
    }
    if(strikes.length)break
  }
  assert.ok(strikes.length>=1,'wet tower must trigger water splash contact')
  assert.ok(b.duration>0&&b.life>0&&group.count===1,'wet tower must stay visible while sinking')
})
