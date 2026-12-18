import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene } from 'three'
import { wakes } from './wakes.mjs'
import { waveHeight } from './water-height.mjs'
import { createMatch, step } from './sim.mjs'

const weather={cloud:.4,night:.1,rain:.1,lightning:0,windX:-4,windZ:6}
function setup() {
  const scene=new Scene(),camera=new PerspectiveCamera(),fx=wakes(scene)
  const state=createMatch('flight'),p=state.players[0]
  Object.assign(p,{x:-160,y:-2.6,z:0,vz:-70})
  camera.position.set(-160,3,8)
  const render=(t,events)=>fx.update(t,1/60,camera,weather,state,p,events)
  const [foam,spray]=scene.children.map(m=>m.geometry)
  return {scene,camera,fx,state,p,foam,spray,render}
}

test('only low, live pilots over water leave wakes and height follows the sea',()=>{
  const {scene,render,p,fx,foam,spray}=setup()
  const update=(x,y,z,hp=100)=>{
    Object.assign(p,{x,y,z,hp})
    render(1)
    return scene.children.every(m=>m.visible)
  }
  assert.equal(update(0,0,0),false) // deck
  assert.equal(update(-160,-1,180),false) // Central
  assert.equal(update(-160,12,0),false)
  assert.equal(update(-160,-2.6,0,0),false)
  assert.equal(update(-160,-2.6,0),true)
  assert.equal(foam.instanceCount,2)
  assert.ok(spray.instanceCount>0)
  assert.equal(foam.attributes.launch.getX(0),-foam.attributes.launch.getX(1))
  assert.ok(Math.abs(foam.attributes.origin.getY(0)-waveHeight(-160,0,1,weather))<.0001)
  for(const m of scene.children)assert.equal(m.userData.noReflection,true)
  p.y=30
  render(3)
  assert.equal(foam.instanceCount+spray.instanceCount,0)
  fx.dispose()
  assert.equal(scene.children.length,0)
})

test('a shot from the simulation throws one ring at the sea, no rings for hits on deck',()=>{
  const {render,p,state,fx,foam,spray}=setup()
  p.y=7
  p.vz=0
  step(state,[{pitch:-.84,yaw:0,weapon:2,fire:true}],1/30)
  assert.ok(state.events.some(e=>e.type==='shot'&&Math.abs(e.y+3)<.01))
  fx.impacts(state.events.splice(0))
  render(1,[{type:'shot',x:0,y:0,z:0},{type:'land',x:0,y:0,z:2}])
  assert.equal(foam.instanceCount,1)
  assert.equal(foam.attributes.launch.getW(0),1)
  assert.ok(spray.instanceCount>0)
  render(1.1,[])
  assert.equal(foam.instanceCount,1)
  fx.clear()
  assert.equal(foam.instanceCount+spray.instanceCount,0)
  fx.dispose()
})

test('ten pilots never reallocate the spray pool, including a simultaneous missile barrage',()=>{
  const {render,p,state,fx,foam,spray}=setup()
  state.players=Array.from({length:10},(_,id)=>({...p,id,x:p.x+id}))
  const arrays=[foam,spray].map(g=>g.attributes.birth.data.array)
  for(let i=0;i<=180;i++){
    for(const player of state.players)player.vz=i%2===0?-70:-69
    render(i/60,state.players.map(({x})=>({type:'missile',x,y:-3,z:1})))
    for(const [index,g] of [foam,spray].entries()){
      assert.equal(g.attributes.birth.data.array,arrays[index])
      assert.ok(g.instanceCount>0&&g.instanceCount<=g.attributes.birth.count)
    }
  }
  assert.ok(arrays.every(a=>a.every(Number.isFinite)))
  fx.dispose()
})

test('travel sampling stays stable at different frame rates and scales down on low quality',()=>{
  const {p,fx,render,foam,spray}=setup()
  function counts(fps,q){
    fx.clear()
    fx.setQuality(q)
    for(let i=0;i<=fps;i++) {
      p.z=35-i/fps*70
      render(i/fps)
    }
    return [foam.instanceCount,spray.instanceCount]
  }
  const [normal,drops]=counts(60,2)
  assert.equal(counts(24,2)[0],normal)
  assert.equal(counts(120,2)[0],normal)
  const [light,fine]=counts(60,0)
  assert.ok(light>0&&light<normal)
  assert.ok(fine>0&&fine<drops*.5)
  fx.dispose()
})

test('a correction between distant positions never draws an artificial wake across town',()=>{
  const {p,fx,render,foam}=setup()
  render(0)
  p.x=-100
  render(.11)
  const origin=foam.getAttribute('origin')
  assert.equal(foam.instanceCount,4)
  for(let i=0;i<4;i++)assert.ok([-160,-100].includes(origin.getX(i)))
  fx.dispose()
})
