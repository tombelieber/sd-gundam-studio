import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Scene} from 'three'
import {neon} from './neon.mjs'
import {outlines, script} from './neon-bending.mjs'
import {shopfronts} from './neon-lots.mjs'
import {shops,streetLighting} from './neon-signs.mjs'
import {chunkById,applyDamage} from './destruction.mjs'
import {counter,hasCounter,plumes} from './neon-stalls.mjs'

test('shop awnings clear the sampled curb and signs stay below the roof',()=>{
  const stores=shopfronts(),fronts=[0,0,0,0],businesses=new Set()
  let signs=0
  for(const p of stores){
    fronts[p.district-1]++
    businesses.add(shops[p.style].name)
    assert.ok(p.support>0)
    assert.ok(p.w>.86 && p.depth>0 && p.depth*1.59<p.clearance)
    assert.ok(Math.abs(p.nx*p.nx+p.nz*p.nz-1)<.00001)
    if(!p.projecting)continue
    signs++
    assert.ok(p.lift>=1.16 && p.height>.3 && (p.lift+p.height)<p.ceiling)
  }
  assert.ok(fronts.every(n=>n>450))
  assert.ok(signs>1400 && signs<stores.length*.65)
  assert.equal(businesses.size,24)
  assert.equal(new Set(stores.map(s=>s.x+','+s.z+','+s.nx)).size,stores.length)
})

test('the tube bender retains inner holes and closes both circuits',()=>{
  const mask=new Uint8Array(144)
  for(let y=1;y<11;y++)for(let x=1;x<11;x++){
    if(y<4||x<4||y>7||x>7)mask[x+12*y]=1
  }
  const circuits=outlines(mask,12,12)
  assert.equal(circuits.length,2)
  for(const line of circuits){
    assert.equal(line.length,5)
    assert.deepEqual(line[0],line.at(-1))
  }
  assert.deepEqual(outlines(new Uint8Array(64),8,8),[])
})

test('a blocked stencil readback keeps the enamel lettering',()=>{
  const blocked={getImageData(){throw new DOMException('Read disabled','SecurityError')}}
  assert.equal(script(blocked).indices.length,0)
  const broken={getImageData(){throw new Error('bad stencil')}}
  assert.throws(()=>script(broken),/bad stencil/)
})

test('serving counters fit inside the awning and leave walking space',()=>{
  const fronts=shopfronts().filter(hasCounter)
  const cart=counter()
  assert.ok(fronts.length>180)
  assert.ok(cart.indices.length/3<2800)
  assert.equal(plumes().indices.length/3,6)
  let depth=0
  for(let i=2;i<cart.data.length;i+=7)depth=Math.max(depth,cart.data[i])
  assert.ok(depth<=1.59)
  for(const s of fronts)assert.ok(s.clearance-depth*s.depth>.33)
})

test('failed shop supports cut lamps, spill and active geometry until restoration',()=>{
  const scene=new Scene(),art=neon(scene),map=scene.userData.neonMap
  const camera=new PerspectiveCamera(52,16/9,.14,3500)
  camera.position.set(115.78,2.34,-138.25)
  camera.lookAt(114.75,2.32,-140.74)
  camera.updateMatrixWorld()
  const me=map.stores.find(s=>Math.hypot(s.x-113.87,s.z+140.975)<.1)
  const support=chunkById(me.support)
  const state={damageChunks:[]}
  const fronts=scene.getObjectByName('Shop windows').geometry
  const refresh=()=>art.update(1,1/60,camera,{night:1},state)
  refresh()
  const n=fronts.instanceCount
  const before=map.texture.image.data.slice()
  map.texture.onUpdate()
  applyDamage(state,support.id,support.hp-1)
  refresh()
  assert.equal(me.dark,false)
  assert.equal(map.revision,0)
  applyDamage(state,support.id,1)
  refresh()
  assert.ok(me.dark)
  assert.equal(map.revision,1)
  assert.ok(fronts.instanceCount<n)
  assert.ok(map.texture.updateRanges.length>0&&map.texture.updateRanges.length<80)
  const expected=streetLighting(map.stores.filter(s=>!s.dark))
  assert.ok(map.texture.image.data.some((value,i)=>value!==before[i]))
  assert.ok(Buffer.from(map.texture.image.data).equals(Buffer.from(expected.texture.image.data)))
  expected.texture.dispose()
  refresh()
  assert.equal(map.revision,1)
  state.damageChunks=[]
  refresh()
  assert.equal(me.dark,false)
  assert.equal(map.revision,2)
  assert.equal(fronts.instanceCount,n)
  assert.ok(Buffer.from(map.texture.image.data).equals(Buffer.from(before)))
  art.dispose()
})

test('commercial streets share a bounded light field and cull on the arena',()=>{
  const scene=new Scene(),art=neon(scene), group=scene.children[0]
  const camera=new PerspectiveCamera(52,16/9,.14,3500)
  const weather={night:1,cloud:.23,wet:.73,windX:4.3,windZ:-.6}
  const map=scene.userData.neonMap
  const [x0,z0,w,d]=map.rect
  const {data,width,height}=map.texture.image
  const light=(x,z)=>{
    const k=4*(Math.floor((z-z0)/d*height)*width+Math.floor((x-x0)/w*width))
    return data[k]+data[k+1]+data[k+2]
  }
  assert.equal(light(0,0),0)
  assert.ok(light(114.4,-141)>38)
  assert.ok(data.byteLength<=4*1024*1024)
  const draw=(x,z)=>{
    camera.position.set(x,1,z)
    camera.updateMatrixWorld()
    art.update(1,1/60,camera,weather)
    let cost=0
    for(const o of group.children){
      if(!o.visible)continue
      const g=o.geometry
      assert.ok(g.instanceCount>0 && g.instanceCount<=g.attributes.tenancy.count)
      cost+=g.index.count*g.instanceCount/3
    }
    return cost
  }
  for(const [q,limit] of [[0,34000],[1,82000],[2,145000]]){
    art.setQuality(q)
    assert.equal(draw(0,0),0)
    for(const [x,z] of [[115,-129],[119,-144],[91,284],[-330,108],[100,-328]]){
      const cost=draw(x,z)
      assert.ok(cost>0&&cost<=limit)
    }
  }
  const gust=group.getObjectByName('Steam from bamboo baskets').material.uniforms.draft
  assert.deepEqual(gust.value.toArray(),[weather.windX,weather.windZ])
  assert.equal(gust,group.getObjectByName('Festival lanterns').material.uniforms.draft)
  let releases=0
  map.texture.addEventListener('dispose',()=>++releases)
  art.dispose()
  assert.equal(releases,1)
  assert.equal(scene.userData.neonMap,undefined)
  assert.equal(scene.children.length,0)
})
