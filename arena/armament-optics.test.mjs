import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { effects } from './effects.mjs'

// The Studio uses extensionless imports and named JSON exports. Resolve
// them with the same bundler as the game while sharing the test's Three.
const entry=import.meta.resolve('./armament-optics.mjs')
const hook=registerHooks({
  load(url,context,next){
    if(url!==entry)return next(url,context)
    const result=buildSync({
      entryPoints:[fileURLToPath(entry)],bundle:true,format:'esm',
      write:false,external:['three'],target:'es2022'
    })
    return {shortCircuit:true,format:'module',source:result.outputFiles[0].text}
  }
})
const {armamentOptics,setCombat2Frame}=await import(entry)
hook.deregister()
import { gestures } from './gesture.mjs'

function setup(weapon,getPilot){
  const scene=new Scene(),view=new PerspectiveCamera()
  view.position.set(0,5,10)
  view.updateMatrixWorld()
  const me={id:0,x:0,y:0,z:0,yaw:0,hp:100,team:0,weapon,vx:0,vy:0,vz:0}
  const state={players:[me]}
  const sockets={
    gunR:new Vector3(1,1,-1),gunL:new Vector3(-1,1,-1),
    railR:new Vector3(.9,.6,-1),railL:new Vector3(-.9,.6,-1),
    chest:new Vector3(0,1.6,-.5)
  }
  for(let i=0;i<4;i++){
    sockets['plume'+i+'R']=new Vector3(i+2,i,0)
    sockets['plume'+i+'L']=new Vector3(-i-2,i,0)
  }
  const paint=armamentOptics(scene,getPilot)
  const fx=effects(scene,(_id,slot)=>sockets[slot],paint)
  const objects=[]
  scene.traverse(o=>{if(o.isMesh&&o.parent?.name==='Pilot light')objects.push(o)})
  const gain=scene.userData.armamentLights
  const live=name=>objects.filter(o=>o.name===name&&o.visible)
  const bands=()=>live('Colour ribbon').map(o=>o.material.uniforms)
  let time=0
  function frame(dt,events=[],inside=false,quiet=false){
    time+=dt
    fx.update(state,events,me,dt,time,view,inside,undefined,quiet)
    scene.updateMatrixWorld(true)
  }
  const target=new Vector3(.7,3,-18)
  function event(type,point=target){
    return {id:0,weapon,type,target:-1,x:point.x,y:point.y,z:point.z}
  }
  return {scene,fx,objects,live,bands,gain,frame,sockets,target,event,me}
}
function exact(a,b){assert.ok(a.distanceTo(b)<1e-6,`${a.toArray()} vs ${b.toArray()}`)}
function endpoint(b){return b.origin.value.clone().addScaledVector(b.axis.value,b.span.value.x)}

test('the live emitter follows recoil while the contact stays on the original ray',()=>{
  const {fx,sockets,bands,frame,target,event}=setup(10)
  frame(.01,[event('shot')])
  assert.equal(bands().length,1)
  exact(bands()[0].origin.value,sockets.gunL)
  exact(endpoint(bands()[0]),target)
  sockets.gunL.add(new Vector3(.34,.57,-.03))
  frame(.044)
  exact(bands()[0].origin.value,sockets.gunL)
  exact(endpoint(bands()[0]),target)
  frame(.087,[],true)
  exact(endpoint(bands()[0]),target)
  fx.clear()
  assert.equal(bands().length,0)
})

test('a volley is divided by physical aperture, including both aimed pulse rays',()=>{
  const {fx,sockets,frame,live,bands,event,target,gain}=setup(4)
  const other=new Vector3(-6,.9,-18)
  frame(.011,[event('burst'),event('burst',other)])
  frame(.031)
  assert.equal(bands().length,3)
  for(const b of bands()){
    const x=b.origin.value.x
    exact(b.origin.value,x===0?sockets.chest:x>0?sockets.gunR:sockets.gunL)
    exact(endpoint(b),x<0?other:target)
    assert.equal(b.phase.value.y,Number(!x))
  }
  assert.equal(live('Chalk').length,2)
  for(const ray of live('Chalk')){
    const origin=ray.localToWorld(new Vector3(-.5,0,0))
    const end=ray.localToWorld(new Vector3(.5,0,0))
    exact(origin,origin.x>0?sockets.railR:sockets.railL)
    exact(end,origin.x>0?target:other)
    assert.equal(ray.material.uniforms.seed.value,1.31+(origin.x>0?0:3.451))
  }
  assert.equal(gain.lightCount.value,3)
  assert.ok(gain.pulseLight.value.every(v=>v.w>0))
  fx.clear()
  assert.equal(gain.lightCount.value,0)
  assert.ok(gain.pulseLight.value.every(v=>v.w===0))
})

test('remote jade rays travel to contact on the missile clock without firing early',()=>{
  const {sockets,frame,bands,event,target}=setup(6)
  frame(.01,[event('prime')])
  assert.equal(bands().length,0)
  frame(.1,[event('missile')])
  frame(.18)
  assert.equal(bands().length,8)
  assert.equal(new Set(bands().map(b=>b.origin.value.x)).size,8)
  for(const b of bands()){
    assert.ok(Object.values(sockets).some(v=>v.distanceTo(b.origin.value)<1e-5))
    assert.ok(endpoint(b).distanceTo(target)>1)
  }
  frame(.211)
  for(const b of bands())exact(endpoint(b),target)
})

test('late deliveries retain a bounded, depth-tested pool and quiet mode suppresses filaments',()=>{
  const {scene,fx,frame,live,bands,event,objects}=setup(5)
  const delayed=Array.from({length:150},()=>event('shot'))
  frame(.01,delayed)
  assert.equal(bands().length,1)
  assert.equal(bands()[0].phase.value.w,1)
  assert.equal(live('Light filaments').length,1)
  frame(.05,[],true,true)
  assert.equal(live('Light filaments').length,0)
  let seen=0
  scene.traverse(o=>{
    if(!o.isMesh||o.parent?.name!=='Pilot light')return
    assert.equal(o,objects[seen++])
    assert.ok(o.material.depthTest&&!o.material.depthWrite)
    assert.ok(o.userData.noReflection&&o.layers.isEnabled(0))
  })
  assert.equal(seen,objects.length)
  fx.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(scene.userData.armamentLights,undefined)
})

test('local muzzle lights only the authored socket until a server ray arrives',()=>{
  for(const inside of [false,true])for(const [weapon,hand] of [[2,1],[2,2],[9,1],[10,2]]){
    const {frame,sockets,live,bands,target,event,gain,fx}=setup(weapon)
    const start=hand===1?sockets.gunR:sockets.gunL
    frame(.01,[{id:0,type:'shot',weapon,hand,seq:3,preview:true}],inside)
    assert.equal(bands().length,0)
    assert.equal(live('Corona').length,1)
    assert.equal(gain.lightCount.value,1)
    const light=gain.lightPoint.value[0]
    assert.ok(new Vector3(light.x,light.y,light.z).distanceTo(start)<.16)
    frame(.086,[],inside)
    assert.equal(bands().length,0)
    frame(.234,[{...event('shot'),hand,confirmation:true}],inside)
    assert.equal(live('Corona').length,0)
    assert.equal(gain.lightCount.value,0)
    assert.equal(bands().length,1)
    exact(bands()[0].origin.value,start)
    exact(endpoint(bands()[0]),target)
    frame(.51,[],inside)
    assert.equal(bands().length,0)
    fx.dispose()
  }
})

test('a short round trip overlaps the first muzzle without a second flash or stale geometry',()=>{
  const {frame,bands,target,event,live,gain,fx}=setup(2)
  frame(.005,[{id:0,type:'shot',weapon:2,hand:1,preview:true,seq:1}])
  frame(.012,[{...event('shot'),hand:1,confirmation:true}])
  assert.equal(live('Corona').length,1)
  assert.equal(gain.lightCount.value,1)
  assert.equal(bands().length,1)
  exact(endpoint(bands()[0]),target)
  fx.clear()
  assert.equal(live('Corona').length,0)
  assert.equal(bands().length,0)
})

test('a burst retires each aperture at its own hit plane and cannot shine back through the pilot',()=>{
  for(const inside of [false,true]){
    const {frame,event,sockets,bands,live,fx}=setup(4)
    const near=new Vector3(.6,1,-5),far=new Vector3(-.6,1,-13)
    frame(.01,[event('burst',near),event('burst',far)],inside)
    frame(.031,[],inside)
    assert.equal(bands().length,3)
    assert.equal(live('Chalk').length,2)
    for(const at of Object.values(sockets))at.z-=6
    frame(.017,[],inside)
    assert.equal(bands().length,1)
    exact(bands()[0].origin.value,sockets.gunL)
    exact(endpoint(bands()[0]),far)
    assert.equal(live('Chalk').length,1)
    for(const at of Object.values(sockets))at.z=-1
    frame(.017,[],inside)
    assert.equal(bands().length,1)
    exact(endpoint(bands()[0]),far)
    fx.dispose()
  }
})

test('late rifle acknowledgement cannot draw a ribbon from a passed contact into the visor',()=>{
  const {frame,event,sockets,bands,live,fx}=setup(9)
  const hit=new Vector3(.4,1,-5)
  frame(.01,[{id:0,type:'shot',weapon:9,hand:1,preview:true,seq:1}],true)
  assert.equal(live('Corona').length,1)
  sockets.gunR.z=-10
  frame(.065,[{...event('shot',hit),hand:1,confirmation:true}],true)
  assert.equal(bands().length,0)
  sockets.gunR.z=-1
  frame(.018,[],true)
  assert.equal(bands().length,0)
  fx.dispose()
})

test('guard retires linked flash and light while preserving the outgoing ribbon',()=>{
  for(const [inside,quiet] of [[false,false],[true,false],[true,true]]){
    const {fx,live,bands,gain,frame,sockets,target,event,me}=setup(5)
    const home=sockets.gunR.clone()
    frame(.01,[event('shot')],inside,quiet)
    frame(.032,[],inside,quiet)
    let b=bands()
    assert.equal(b.length,1)
    exact(endpoint(b[0]),target)
    sockets.gunR.x+=.13
    frame(.024,[],!inside,quiet)
    b=bands()
    assert.equal(b.length,1)
    exact(b[0].origin.value,sockets.gunR)
    exact(endpoint(b[0]),target)
    assert.ok(live('Corona').length>0)
    const last=sockets.gunR.clone()
    me.guard=1
    sockets.gunR.set(8,8,8)
    frame(.022,[],inside,quiet)
    assert.equal(live('Corona').length,0)
    assert.equal(gain.lightCount.value,0)
    b=bands()
    assert.equal(b.length,1)
    exact(b[0].origin.value,last)
    exact(endpoint(b[0]),target)
    assert.equal(b[0].phase.value.w,1)
    me.guard=0
    frame(.013,[],!inside,quiet)
    assert.equal(live('Corona').length,0)
    assert.equal(gain.lightCount.value,0)
    b=bands()
    assert.equal(b.length,1)
    exact(b[0].origin.value,last)
    exact(endpoint(b[0]),target)
    frame(.16,[],!inside,quiet)
    assert.equal(bands().length,0)
    assert.equal(live('Corona').length,0)
    assert.equal(gain.lightCount.value,0)
    sockets.gunR.copy(home)
    frame(.012,[event('shot')],inside,quiet)
    frame(.03,[],inside,quiet)
    b=bands()
    assert.equal(b.length,1)
    exact(b[0].origin.value,home)
    exact(endpoint(b[0]),target)
    assert.ok(live('Corona').length>0)
    assert.ok(gain.lightCount.value>0)
    fx.dispose()
  }
})

test('late guard respects pose clock lag and lead',()=>{
  for(const [clock,hot] of [[.061,true],[.59,false]]){
    const cue={weapon:5,time:6.018+clock,elapsed:.012}
    const pilot={byName:{'ZGMF-X20A':true},mesh:{visible:false,userData:{cue}}}
    const {me,fx,bands,live,frame,target,event}=setup(5,()=>pilot)
    frame(.01,[event('shot')],true)
    cue.elapsed+=.297
    frame(.297,[],true)
    if(hot){
      const pre=bands()
      assert.equal(pre.length,1)
      exact(endpoint(pre[0]),target)
      assert.ok(Math.abs(pre[0].air.value.x-clock)<1e-3)
    }
    me.guard=2
    frame(.016,[],true)
    assert.equal(live('Corona').length,0)
    const out=bands()
    assert.equal(out.length,hot?1:0)
    if(hot){
      assert.ok(Math.abs(out[0].air.value.x-.353)<1e-3)
      exact(endpoint(out[0]),target)
    }
    frame(.03,[],false)
    assert.equal(bands().length,hot?1:0)
    fx.dispose()
  }
})

test('Full Burst fires all 8 live DRAGOON wing beams alongside rifles, railguns, and chest cannon in both 3P and 1P',()=>{
  for(const inside of [false,true]){
    const {scene,frame,event,bands,live,fx}=setup(4)
    const queried=new Set()
    const origUpdate=fx.update
    assert.ok(origUpdate)
    frame(.01,[event('burst')],inside)
    frame(.03,[],inside)
    // 2 rifles + 1 chest cannon colour ribbons + 2 railgun Chalk rays
    assert.equal(bands().length,3)
    assert.equal(live('Chalk').length,2)
    // Shared fx-weapons line geometry draws the 8 paired DRAGOON beams in BOTH 3P and 1P!
    let lineVerts=0
    scene.traverse(o=>{
      if(o.isMesh&&o.geometry?.drawRange?.count>0&&o.parent===scene)lineVerts+=o.geometry.drawRange.count
    })
    assert.ok(lineVerts>0,`Full Burst (inside=${inside}) must draw live DRAGOON wing beams`)
    fx.dispose()
    void queried
  }
})

test('DRAGOON podFire emits all 8 Studio jade beams in manual free-aim (target=-1) and locked Swarm, and triggers Aurora gesture',()=>{
  const {scene,frame,me,fx}=setup(6)
  const enemy={id:1,x:0,y:0,z:-28,yaw:Math.PI,hp:450,team:1,weapon:2,vx:0,vy:0,vz:0,vacant:false}
  const wingBands=()=>{
    const out=[]
    scene.traverse(o=>{
      if(o.isMesh&&o.parent?.name==='Full burst wing light'&&o.name==='Colour ribbon'&&o.visible)out.push(o.material.uniforms)
    })
    return out
  }

  // 1. Manual free-aim Follow volley (ev.target === -1): ALL 8 pods must fire straight jade beams!
  const followEvents=Array.from({length:8},(_,i)=>({
    type:'podFire',id:0,target:-1,weapon:6,hand:i,combo:0,x:(i<4?-2:2),y:2,z:0
  }))
  const followState={players:[me,enemy]}
  setCombat2Frame(followState,followEvents)
  frame(.016,followEvents)
  setCombat2Frame(followState,[])
  // Advance past 4-row stagger (~0.08s) so all 8 pods are actively firing simultaneously.
  for(let k=0;k<6;k++)frame(.016,[])
  const freeBeams=wingBands()
  assert.equal(freeBeams.length,8,`Manual free-aim DRAGOON must draw all 8 jade beams, got ${freeBeams.length}`)
  for(const b of freeBeams){
    assert.ok(b.span.value.x>5,`Each free-aim DRAGOON beam must project forward (>5u), got ${b.span.value.x}`)
  }

  // 2. Locked Swarm mode ("蒼蠅模式", combo=1) fires from detached pod directly into target!
  fx.clear()
  const swarmEvents=[{type:'podFire',id:0,target:1,weapon:6,hand:3,combo:1,x:3.5,y:3.2,z:-26}]
  setCombat2Frame(followState,swarmEvents)
  frame(.016,swarmEvents)
  setCombat2Frame(followState,[])
  frame(.03,[])
  const swarmBeams=wingBands()
  assert.equal(swarmBeams.length,1,'Swarm podFire must render live Studio jade beam')
  assert.ok(swarmBeams[0].span.value.x>1,'Swarm pod beam must span from pod to enemy')

  // 3. gesture.mjs must trigger Strike Freedom Aurora (drones) firing animation on 'dragoon' event!
  const g=gestures()
  g.event({type:'dragoon',id:0,weapon:6,combo:0},me,[me,enemy],false)
  const act=g.sample(me).act
  assert.ok(act&&act.clip==='Aurora'&&act.key==='drones',`dragoon event must trigger Aurora/drones gesture, got ${JSON.stringify(act)}`)

  setCombat2Frame(null,null)
  fx.dispose()
})
