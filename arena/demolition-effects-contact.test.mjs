import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { demolitionEffects } from './demolition-effects.mjs'
import { fragments, limits } from './demolition-effects-body.mjs'
import { debrisContacts } from './demolition-effects-contact.mjs'
import { createMatch, join, step } from './sim.mjs'
import { seaLevel, waveHeight } from './water-height.mjs'
import { rippleField } from './water-ripples.mjs'

const climate={windX:7,windZ:-3,rain:.16,night:.23,cloud:.1}
const dt=1/60
function group(kind){
  return {data:new Float32Array(limits[kind]*12),upload(count){this.count=count}}
}
function camera(){
  const c=new PerspectiveCamera(54,16/9,.14,3500)
  c.position.set(30,1,-80.5)
  return c
}

test('water absorbs the first actual wave contact and receives a local impulse',()=>{
  const seen=[]
  const contact=debrisContacts({splash:(...args)=>seen.push(args)})
  const pool=fragments('wall',group('wall'))
  const b=pool.take(1,0,3)
  b.p.set(103,-2.43,0)
  b.size.set(1,.2,.3)
  b.v.set(.2,-3,.2)
  b.axis.set(1,0,0)
  b.spin=0
  const eye=camera()
  eye.position.set(110,2,0)
  const water=rippleField()
  let count=0
  for(let i=0;i<28;i++){
    contact.begin(dt,i*dt,climate,eye.position,2,false,[])
    pool.update(dt,[],false,eye,false,()=>assert.fail('dry land'),()=>{},null,contact)
    if(i===1)assert.equal(seen.length,0,'pilot floor must not absorb a falling object')
    if(contact.splashes.length){
      count++
      const [{x,y,z}]=contact.splashes
      assert.equal(y,seaLevel)
      assert.equal(seen[0][2],waveHeight(x,z,i*dt,climate))
      water.impacts(contact.splashes)
      water.update(i*dt,1/45,null,{x,y:4,z,hp:1},eye)
      assert.ok(water.region.z>0)
    }
  }
  assert.equal(count,1)
  assert.equal(seen.length,1)
  assert.equal(b.life,0)
  water.dispose()
})

test('the tilted hull lands on its lowest corner without passing through the deck',()=>{
  const pool=fragments('wall',group('wall'))
  const b=pool.take(77,0,5)
  b.p.set(0,4,0)
  b.size.set(1.2,.92,.44)
  b.axis.set(1,.5,-.8).normalize()
  b.rotation.setFromAxisAngle(b.axis,.71)
  b.spin=0
  const eye=camera()
  let low=Infinity
  for(let i=0;i<60&&!b.bounces;i++){
    pool.update(dt,[],false,eye,false,()=>{},()=>{})
    for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){
      const v=new Vector3(x,y,z).multiply(b.size).applyQuaternion(b.rotation)
      low=Math.min(low,b.p.y+v.y)
    }
  }
  assert.ok(b.bounces)
  assert.ok(Math.abs(low)<1e-6)
})

test('a hard glass hit chips once and shards use the original bounded body pool',()=>{
  const g=group('glass'),pool=fragments('glass',g)
  const contact=debrisContacts({},null,pool)
  const eye=camera()
  eye.position.set(2,1,4)
  const b=pool.take(37,0,5)
  b.p.set(0,.11,0)
  b.size.set(.32,.17,.014)
  b.v.set(5,-11,0)
  b.axis.set(1,0,0)
  b.spin=0
  let peak=0
  for(let i=0;i<90;i++){
    contact.begin(dt,i*dt,climate,eye.position,2,false,[])
    pool.update(dt,[],false,eye,false,()=>{},()=>{},null,contact)
    contact.flush()
    peak=Math.max(peak,g.count)
    if(!i){
      assert.ok(b.v.y>0&&b.v.x>0&&b.v.x<5)
      assert.ok(b.size.x<.2)
    }
  }
  assert.equal(peak,4)
  assert.equal(g.count,0)
})

test('a harbour breach replays identically and never changes authoritative damage or events',()=>{
  const scene=new Scene(),eye=camera(),fx=demolitionEffects(scene)
  const state=createMatch('flight',.4)
  const me=join(state,0,0,'Pilot')
  const yaw=Math.PI*.5
  Object.assign(me,{x:24,y:4.97,z:-78.45,yaw})
  for(let i=0;i<18;i++){
    state.events=[]
    step(state,[{weapon:8,fire:true,yaw}])
    if(state.events.some(e=>e.type==='fracture'&&!e.blocked)) break
  }
  assert.ok(state.events.some(e=>e.type==='fracture'&&!e.blocked))
  const intact=structuredClone(state)
  function replay(quality,reduced=false){
    fx.clear()
    fx.setQuality(quality)
    const hash=createHash('sha256')
    let foam=0,impulses=0
    for(let i=0;i<180;i++){
      fx.update(state,i?[]:state.events,me,dt,i*dt,eye,false,climate,reduced)
      assert.ok(fx.splashes.length<=5)
      impulses+=fx.splashes.length
      hash.update(JSON.stringify(fx.splashes))
      for(const m of scene.children){
        const {instanceCount,attributes}=m.geometry
        const {array,stride,count}=attributes.center.data
        assert.ok(instanceCount<=count)
        hash.update(array.subarray(0,instanceCount*stride))
        if(attributes.phase)for(let j=0;j<instanceCount;j++){
          if(attributes.phase.getX(j)<-1.5)foam++
        }
      }
    }
    return {impulses,foam,digest:hash.digest('hex')}
  }
  assert.equal(scene.children.length,5)
  const full=replay(2)
  assert.ok(full.foam>0&&full.impulses>0)
  assert.deepEqual(replay(2),full)
  const low=replay(0),reduced=replay(2,true)
  assert.ok(low.foam<full.foam)
  assert.equal(reduced.foam+reduced.impulses,0)
  assert.deepEqual(structuredClone(state),intact)
  fx.dispose()
  assert.equal(scene.children.length,0)
})
