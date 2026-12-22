import {test} from 'node:test'
import {registerHooks} from 'node:module'
import assert from 'node:assert/strict'
import {MOUSE} from 'three'
import {pilotControl} from './pilot-control.js'
import {pilotInput,signalKeys} from './pilot-input.js'
import {pilotIcon} from './pilot-icons.js'

// Match the JSON and extension handling of the Studio bundle.
const hook=registerHooks({
 resolve(key,context,next){
  if(key==='./fans.json')return {...next(key,context),importAttributes:{type:'json'}}
  return next(key==='./stage/effects'?'./stage/effects.js':key,context)
 }
})
const {library}=await import('./library.js').finally(()=>hook.deregister())
const units=Object.keys(library)

function fixture(unit='destiny',storage){
 const {actions}=library[unit]
 const history=[]
 let clip,t,playing
 function play(id,at=0){
  clip=actions.find(a=>a.id===id)
  assert.ok(clip&&at>=0&&at<=clip.duration,id+' @ '+at)
  history.push(id)
  t=at
  playing=true
 }
 const p=pilotControl({unit,actions,storage,play})
 play(p.resting())
 function advance(frames,rate=1){
  for(let f=0;f<frames&&playing;f++){
   const next=p.sample(clip,t+rate/60)
   if(next===null)continue
   assert.ok(Number.isFinite(next)&&next>=0&&next<=clip.duration)
   t=next
   if(t===clip.duration){
    if(clip.type==='state')playing=false
    else t=0
   }
  }
 }
 return {p,s:p.state,advance,history,get t(){return t},get clip(){return clip}}
}
const memory=()=>{
 const m=new Map()
 return {getItem:key=>m.get(key),setItem:(key,value)=>m.set(key,value)}
}

test('bank recall is isolated by unit and validates stale or inaccessible storage',()=>{
 const storage=memory()
 const a=fixture('destiny',storage)
 a.p.select(2)
 a.p.select('cycle')
 a.p.select(3)
 a.p.select('cycle')
 a.p.select(4)
 assert.equal(fixture('legend',storage).s.selected,'rifle')
 const b=fixture('destiny',storage)
 assert.equal(b.s.rack.bank,2)
 for(const expected of ['vulcan','arondightEX','blast']){
  b.p.select('cycle')
  assert.equal(b.s.selected,expected)
 }
 for(const invalid of ['!','{"bank":1,"picks":["bad","__proto__"]}','{"bank":-1}']){
  const f=fixture('destiny',{getItem:()=>invalid,setItem(){throw Error('blocked')}})
  assert.ok(f.s.rack.slots.includes(f.s.selected))
  f.p.select('palmaSword')
  assert.equal(f.s.selected,'palmaSword')
 }
})
for(const unit of units){
 test(unit+' · all authored attacks are reachable via the rack, HUD and trigger',()=>{
  const f=fixture(unit),{s,p}=f
  const seen=new Set()
  for(let bank=0;bank<3;bank++){
   assert.equal(s.rack.bank,bank)
   assert.equal(new Set(s.rack.slots).size,4)
   for(let i=0;i<4;i++){
    p.select(i+1)
    assert.equal(s.selected,s.rack.slots[i])
    assert.doesNotMatch(pilotIcon(s.selected),/undefined/)
    p.attack()
    assert.equal(f.clip.id,s.selected)
    assert.ok(s.firing)
    seen.add(s.selected)
    f.advance(Math.ceil(f.clip.duration*60)+1)
    assert.equal(f.clip.id,p.resting())
    assert.equal(s.firing,false)
   }
   p.select('cycle')
  }
  assert.deepEqual(seen,new Set(library[unit].actions.filter(a=>a.type==='attack').map(a=>a.id)))
  assert.deepEqual(seen,new Set(s.rack.weapons))
  for(let i=4;i<s.rack.weapons.length;i++){
   p.select(i+1)
   assert.equal(s.selected,s.rack.weapons[i])
  }
 })
 test(unit+' · stow remains latched and a held trigger draws before firing',()=>{
  const f=fixture(unit),{p,s}=f
  const holster=unit==='destiny'?'holster':'stowed'
  p.stow()
  f.advance(600)
  assert.deepEqual([s.stowed,p.resting(),f.clip.id],[true,holster,holster])
  const t=f.t
  p.hold('fire','Space',true)
  f.advance(1)
  assert.ok(f.t<t&&f.clip.id===holster)
  f.advance(Math.ceil(t*60))
  assert.equal(f.clip.id,'rifle')
  f.advance(255)
  assert.equal(f.clip.id,'rifle')
  assert.equal(f.history.filter(id=>id==='rifle').length,2)
  p.hold('fire','Space',false)
  f.advance(255)
  assert.equal(f.clip.id,'idle')
 })
 test(unit+' · held defense waits for a fully raised shield, counters and recovers',()=>{
  const f=fixture(unit),{s,p}=f
  p.hold('guard','ShiftLeft',true)
  p.hold('guard',4,true)
  p.hold('guard','ShiftLeft',false)
  p.attack()
  f.advance(117)
  assert.equal(f.clip.id,'guard')
  assert.ok(f.t>=1.9)
  f.advance(2)
  assert.equal(f.clip.id,unit==='legend'?'aegis':'rifle')
  f.advance(600)
  assert.equal(f.clip.id,'guard')
  assert.equal(f.t,f.clip.hero)
  p.hold('guard',4,false)
  assert.ok(!s.guarding)
  f.advance(180)
  assert.equal(f.clip.id,'idle')
  p.select(2)
  p.hold('guard',3,true)
  p.hold('fire','Space',true)
  f.advance(480)
  assert.equal(f.clip.id,'guard')
  p.release()
  f.advance(180)
  assert.equal(f.clip.id,'idle')
 })
 test(unit+' · SF emote names, movement cancellation and all flight maneuvers',()=>{
  const f=fixture(unit),{p,s}=f
  const aliases={hello:'wave',understood:'roger',group:'gather',ult:'ultimate'}
  const emotes=library[unit].actions.filter(a=>a.type==='emote').map(a=>a.id)
  assert.deepEqual(new Set(emotes),new Set(Object.values(signalKeys)))
  for(const input of [...emotes,...Object.keys(aliases)]){
   assert.ok(p.perform(input))
   assert.equal(f.clip.id,aliases[input]??input)
   p.move()
   assert.equal(f.clip.id,'idle')
  }
  assert.ok(!p.perform('__proto__'))
  p.toggleFlight()
  f.advance(600)
  for(const id of ['dash','arrival','flip']){
   assert.ok(p.perform(id))
   f.advance(400)
   assert.ok(s.flying)
   assert.equal(f.clip.id,'flight')
  }
  p.stow()
  p.attack()
  assert.ok(s.drawing&&!s.firing)
  p.drawn()
  assert.equal(f.clip.id,'rifle')
  f.advance(300)
  p.toggleFlight()
  const at=f.t
  f.advance(1)
  assert.ok(f.t<at)
  f.advance(150)
  assert.equal(f.clip.id,'idle')
 })
}
test('one sample clock owns held shots at quarter and double speed',()=>{
 for(const rate of [.25,2]){
  const f=fixture()
  f.p.hold('fire','Space',true)
  const frames=Math.floor(f.clip.duration*60/rate)
  f.advance(frames-1,rate)
  assert.equal(f.history.length,2)
  f.advance(2,rate)
  assert.deepEqual(f.history,['idle','rifle','rifle'])
  f.p.perform('dash')
  f.advance(1250,rate)
  assert.equal(f.clip.id,'idle')
 }
})
test('only authored shield choices are exposed and incompatible fire is blocked',()=>{
 const f=fixture()
 f.p.hold('guard',1,true)
 for(const id of ['dualSolidus','shieldLong']){
  f.p.cycleCover()
  f.advance(480)
  assert.equal(f.clip.id,id)
  assert.ok(f.t>1.4)
  f.p.attack()
  assert.equal(f.clip.id,id==='dualSolidus'?id:'rifle')
 }
 f.p.release()
 for(const unit of ['legend','infinite-justice'])assert.deepEqual(fixture(unit).s.covers,['L'])
})

// Use native event dispatch and abort semantics without starting a renderer.
function inputs(){
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{defaultView:win})
 const canvas={ownerDocument:doc,focus(){}}
 const element=()=>Object.assign(new EventTarget(),{
  setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0,width:100,height:100})
 })
 const hud={box:element(),stick:element(),guard:element(),fire:element(),fly:element(),menu:element(),steer(){}}
 hud.box.contains=el=>Object.values(hud).includes(el)
 const buttons={LEFT:MOUSE.ROTATE}
 const f=fixture()
 let enabled=true
 const input=pilotInput({canvas,hud,buttons,machine:f.p,enabled:()=>enabled,reset:f.p.reset})
 function emit(el,type,attrs={}){
  const e=new Event(type,{cancelable:true})
  for(const [key,value] of Object.entries(attrs))Object.defineProperty(e,key,{value})
  el.dispatchEvent(e)
  return e.defaultPrevented
 }
 const down=(code,attrs)=>emit(win,'keydown',{code,target:canvas,...attrs})
 const up=code=>emit(win,'keyup',{code,target:canvas})
 const pointer=(el,type,attrs)=>emit(el,type,{button:0,pointerId:1,clientX:50,clientY:50,
  pointerType:'mouse',target:el===win?canvas:el,...attrs})
 return {...f,input,buttons,hud,win,doc,emit,down,up,pointer,enable:value=>enabled=value}
}

test('native controls, menus, modifier keys, repeat and teardown never leak commands',()=>{
 const {down,up,s,input,enable}=inputs()
 enable(false)
 assert.equal(down('Space'),false)
 enable(true)
 for(const attrs of [{metaKey:true},{altKey:true},{ctrlKey:true},{repeat:true},{isComposing:true},{target:{closest:()=>true}}]){
  assert.equal(down('Space',attrs),false)
 }
 assert.equal(s.active,'idle')
 assert.equal(down('KeyR'),true)
 down('KeyR',{repeat:true})
 assert.equal(s.rack.bank,1)
 down('Numpad3')
 assert.equal(s.selected,'arondightEX')
 down('KeyZ')
 assert.equal(s.emote,'wave')
 down('ShiftLeft')
 assert.ok(s.guarding)
 enable(false)
 up('ShiftLeft')
 assert.equal(s.guarding,false)
 enable(true)
 input.destroy()
 assert.equal(down('Space'),false)
 assert.equal(s.firing,false)
})
test('Orbit drag, pinch and pointer cancellation do not trigger even on return to the down point',()=>{
 const {win,pointer,s,enable}=inputs()
 pointer(win,'pointerdown')
 pointer(win,'pointermove',{clientX:85})
 pointer(win,'pointerup')
 pointer(win,'pointerdown')
 pointer(win,'pointerdown',{pointerId:2,pointerType:'touch'})
 pointer(win,'pointerup',{pointerId:2})
 pointer(win,'pointerup')
 pointer(win,'pointerdown')
 pointer(win,'pointercancel')
 pointer(win,'pointerup')
 pointer(win,'pointerdown')
 pointer(win,'pointerup',{clientX:80})
 pointer(win,'pointerdown')
 pointer(win,'pointerup',{button:2})
 pointer(win,'pointerdown')
 pointer(win,'pointerup',{ctrlKey:true})
 enable(false)
 pointer(win,'pointerdown')
 enable(true)
 pointer(win,'pointerup')
 assert.equal(s.firing,false)
 pointer(win,'pointerdown')
 pointer(win,'pointerup')
 assert.equal(s.active,'rifle')
})
test('multi-touch steers independently of guard, momentary flight and fire; blur clears every hold',()=>{
 const {pointer,emit,win,input,buttons,hud,down,s,advance}=inputs()
 pointer(hud.stick,'pointerdown',{clientX:95,clientY:5})
 const direction=input.direction()
 assert.ok(Math.abs(direction.x-Math.SQRT1_2)<1e-7&&direction.x===direction.y)
 pointer(hud.fly,'pointerdown',{pointerId:2,timeStamp:100})
 assert.ok(s.flying)
 pointer(hud.fly,'pointerup',{pointerId:2,timeStamp:470})
 assert.ok(!s.flying)
 pointer(hud.fly,'pointerdown',{pointerId:2,timeStamp:500})
 pointer(hud.fly,'pointerup',{pointerId:2,timeStamp:590})
 pointer(hud.fly,'lostpointercapture',{pointerId:2,timeStamp:591})
 assert.ok(s.flying)
 down('KeyF')
 assert.ok(!s.flying)
 pointer(hud.guard,'pointerdown',{pointerId:3})
 assert.ok(s.guarding)
 pointer(hud.guard,'lostpointercapture',{pointerId:3})
 assert.ok(!s.guarding)
 pointer(hud.fire,'pointerdown',{pointerId:4})
 pointer(hud.fire,'pointercancel',{pointerId:4})
 advance(260)
 assert.equal(s.active,'idle')
 down('ShiftRight')
 assert.equal(buttons.LEFT,MOUSE.PAN)
 down('KeyV')
 down('Space')
 emit(win,'blur')
 assert.deepEqual(input.direction(),{x:0,y:0})
 assert.ok(!s.guarding&&!s.flying)
 assert.equal(buttons.LEFT,MOUSE.ROTATE)
 advance(600)
 assert.equal(s.active,'idle')
})
test('opposing keys cancel; focus loss drops a queued counter and a held virtual attack',()=>{
 const {input,down,up,win,doc,emit,hud,pointer,s,advance}=inputs()
 down('KeyA')
 down('ArrowRight')
 assert.equal(input.direction().x,0)
 up('KeyA')
 assert.equal(input.direction().x,1)
 down('ShiftLeft')
 down('Space')
 advance(30)
 doc.hidden=true
 emit(doc,'visibilitychange')
 assert.equal(input.direction().x,0)
 advance(600)
 assert.equal(s.active,'idle')
 pointer(hud.fire,'pointerdown',{pointerId:7})
 emit(win,'pagehide')
 advance(260)
 assert.equal(s.active,'idle')
})

test('ready frames hold before ignition and resume the same take without remounting',()=>{
 const firstCue={
  destiny:{arondight:2.936,cannon:2.3},
  'infinite-justice':{lacerta:2.5,staff:2.5,griffon:.75,edge:1.44},
  legend:{staff:2.967,sabers:2.52,dragoon:1.7,crossFire:1.58,spikes:1.57,mounted:.85}
 }
 for(const unit of units){
  for(const [id,first] of Object.entries(firstCue[unit])){
   const f=fixture(unit),{s,p}=f
   p.select(id)
   f.advance(600)
   assert.equal(f.clip.id,id)
   assert.ok(f.t>0&&f.t<first&&!s.firing,unit+' '+id)
   const held=f.t
   f.advance(240,2)
   assert.equal(f.t,held)
   p.attack()
   assert.equal(f.t,held)
   assert.ok(s.firing)
   f.advance(1)
   assert.ok(f.t>held)
   f.advance(1200)
   assert.equal(f.t,held)
   assert.equal(s.firing,false)
  }
 }
})
test('a recall runs along the original score, can redirect and drops buffered fire on blur',()=>{
 const f=fixture('legend'),{p,s}=f
 p.select('spikes')
 f.advance(240)
 const at=f.t
 p.select('crossFire')
 f.advance(10)
 assert.equal(f.clip.id,'spikes')
 assert.ok(f.t>0&&f.t<at)
 p.select('staff')
 p.attack()
 p.release()
 f.advance(600)
 assert.equal(f.clip.id,'staff')
 assert.ok(!s.firing)
 assert.equal(f.t,s.rack.readyAt)
 assert.ok(!f.history.includes('crossFire'))
 p.perform('wave')
 f.advance(150)
 assert.equal(s.emote,'wave')
 p.move()
 f.advance(60)
 assert.equal(f.clip.id,'staff')
 assert.equal(s.emote,null)
})
test('release interrupts a queued counter during the previous weapon return',()=>{
 const {p,s,advance}=fixture('destiny')
 p.select('arondight')
 advance(200)
 p.select('rifle')
 p.hold('guard',4,true)
 p.hold('fire',5,true)
 advance(10)
 p.hold('guard',4,false)
 advance(200)
 assert.equal(s.active,'idle')
 assert.equal(s.firing,false)
})
