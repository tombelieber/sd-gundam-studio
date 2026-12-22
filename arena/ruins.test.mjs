import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera, Raycaster, Scene, ShaderLib, Texture, Vector3} from 'three'
import {applyDamage,chunkById,chunkNeighbor,firstStructure} from './destruction.mjs'
import {cutSurfaces,down,envelope,neighbors,wallSpans} from './ruins-cut.mjs'
import {ruins} from './ruins.mjs'
import {finish,Masonry,stride} from './ruins-mesh.mjs'
import {architecture} from './architecture.mjs'
import * as wheel from './lm-wheel.mjs'
import {gridOf} from './chunk-layout.mjs'
import {boxes} from './cover-layout.mjs'
import {hull} from './ruins-structure.mjs'
import {rubble} from './ruins-rubble.mjs'
import {buildings,structures} from './skyline-collision.mjs'

test('rotated outlines include only retained wall spans across concave lots',()=>{
  const outline=[[0,0],[4,0],[4,4],[3,4],[3,1],[1,1],[1,4],[0,4]]
  assert.deepEqual(wallSpans(outline,1,2,-1,5),[[0,1],[3,4]])
  assert.deepEqual(wallSpans(outline,1,2,.75,3.25),[[.75,1],[3,3.25]])
  assert.deepEqual(wallSpans(outline,0,2,-1,5),[[0,1]])
  assert.deepEqual(wallSpans([[0,1],[1,0],[2,1],[1,2]],0,.5,-1,4),[[.5,1.5]])
})

test('first structural wheel breach holds the moving rim until restoration, independent of rain',t=>{
  const scene=new Scene(),city=architecture(scene,{wheel})
  t.after(()=>city.dispose())
  const shader={...ShaderLib.standard,uniforms:{}}
  scene.children[0].material.onBeforeCompile(shader)
  const {lmTurn,lmRain}=shader.uniforms
  const {id}=firstStructure(new Vector3(-101,8,110),new Vector3(-101,8,130),[])
  const {hp}=chunkById(id)
  const state={damageChunks:[]}
  function check(time,phase=time) {
    city.update(time,.016,null,{rain:.4},state)
    const a=phase*Math.PI/150
    assert.deepEqual(lmTurn.value.toArray(),[Math.cos(a),Math.sin(a)])
    assert.deepEqual(lmRain.value.toArray(),[time,.4])
  }
  for (const at of [0,16.93,97.15,154]) {
    state.damageChunks=[]
    check(0)
    applyDamage(state,id,hp-1)
    check(at*.98)
    applyDamage(state,id,1)
    check(at)
    check(at+2,at)
    applyDamage(state,first,1)
    check(at+4,at)
    state.damageChunks=[]
    check(at+6)
  }
})

test('open wheel spokes and ferry galleries do not acquire enclosed office floors',()=>{
  const points=new Masonry()
  for (const [start,end] of [
    [new Vector3(-101,8,110),new Vector3(-101,8,130)],
    [new Vector3(-94,1,84),new Vector3(-93,1,93)]
  ]) {
    const first=firstStructure(start,end,[])
    const cell=chunkById(first.id)
    const shape=envelope(cell)
    assert.ok(shape.site.landmark?.key==='wheel' || shape.site.lot[4]<0)
    hull(points,cutSurfaces(cell,neighbors(cell.id,new Set([cell.id])),shape))
    const vertices=points.take()
    assert.ok(vertices.length>0)
    for (let i=3;i<vertices.length;i+=stride) assert.ok(vertices[i]!==finish.room)
  }
})

test('permanent ferry debris stays supported by the rotated quay at every terminal',()=>{
  const points=new Masonry()
  let count=0
  for (const {site,start} of structures) {
    if (site.lot?.[4]!==-1) continue
    const grid=gridOf(buildings[start])
    for (let id=grid.base;id<grid.end;id++) {
      const cell=chunkById(id)
      if (!cell) continue
      const shape=envelope(cell)
      const {outline}=shape.bands[0]
      const surface=cutSurfaces(cell,0,shape)
      for (const fine of [false,true]) rubble(points,surface,fine)
      const vertices=points.take()
      for (let i=0;i<vertices.length;i+=stride) {
        const x=vertices[i],z=vertices[i+2]
        const spans=wallSpans(outline,0,x,-Infinity,Infinity)
        assert.ok(spans.some(([a,b])=>a<=z && z<=b),`Unsupported quay rubble at ${x},${z}`)
      }
    }
    count++
  }
  assert.ok(count>0)
})

const eye=new Vector3(-145,25,113),goal=new Vector3(-145,25,140)
const first=firstStructure(eye,goal,[]).id
const second=chunkNeighbor(first,16)

test('two consecutive IFC breaches leave no shared wall or floating slab',()=>{
  const cell=chunkById(first),site=envelope(cell)
  assert.equal(site.site.landmark.key,'ifc')
  const cut=ids=>cutSurfaces(cell,neighbors(first,new Set(ids)),site)
  const single=cut([first])
  assert.equal(single.decks.length,2)
  assert.equal(single.walls.filter(w=>w.nz===-1).length,1)
  assert.ok(single.walls.every(w=>Math.abs(w.pitch-.886)<1e-7))
  for (const deck of single.decks) {
    const area=deck.cuts.reduce((a,part)=>a+part.area,0)
    assert.ok(area>cell.w*cell.d*.3&&area<cell.w*cell.d)
    for (const {a,b,c} of deck.cuts) {
      for (const [x,z] of [a,b,c]) {
        assert.ok(Math.abs(x-cell.x)<=cell.w/2+1e-6)
        assert.ok(Math.abs(z-cell.z)<=cell.d/2+1e-6)
      }
    }
  }
  assert.equal(cut([first,second]).walls.filter(w=>w.nz===-1).length,0)
  assert.equal(cut([first,chunkNeighbor(first,4)]).decks.length,1)
})

test('collapsed curtain panels stay on their floor below cockpit sight height',()=>{
  const points=new Masonry()
  let glass=0
  for (const id of [first,second]) {
    const cell=chunkById(id),shape=envelope(cell)
    const surface=cutSurfaces(cell,down,shape)
    for (const fine of [false,true]) rubble(points,surface,fine)
    const data=points.take()
    for (let i=0;i<data.length;i+=stride) {
      assert.ok(data[i+1]-surface.decks[0].y<1.6)
      if (data[i+3]!==finish.panel) continue
      const spans=wallSpans(shape.bands[0].outline,0,data[i],-Infinity,Infinity)
      assert.ok(spans.some(([lo,hi])=>lo<=data[i+2] && data[i+2]<=hi))
      glass++
    }
  }
  assert.ok(glass>0)
})

function fixture() {
  const scene=new Scene(),camera=new PerspectiveCamera(),rooms=new Texture()
  camera.position.copy(eye)
  const patina=new Texture()
  const model=ruins(scene,{rooms:{value:rooms},patina:{value:patina}})
  function draw(state) {
    // Several frames may be needed when an entire district collapses at once.
    for (let i=0;i<8;i++) model.update(2,.016,camera,{wet:.4,night:.2},state)
    return scene.children.filter(mesh=>mesh.visible)
  }
  return {scene,camera,rooms,patina,model,draw}
}

test('shadow warmup submits no triangles, retires once and preserves a direct join into damage',t=>{
  for (const active of [false,true]) {
    const {scene,model,draw}=fixture()
    t.after(()=>model.dispose())
    const shell=scene.children[0]
    model.prepare()
    assert.equal(shell.geometry.drawRange.count,0)
    assert.ok(shell.visible && shell.userData.noReflection)
    if (active) draw({damageChunks:[[first,chunkById(first).hp]]})
    shell.onAfterRender()
    assert.equal(shell.visible,active)
    assert.equal(shell.userData.noReflection,false)
    assert.equal(Object.hasOwn(shell,'onAfterRender'),false)
  }
})

test('the actual rendered debris and authoritative hitscan agree on a through shot',()=>{
  const view=fixture()
  const state={damageChunks:[]}
  const ray=new Raycaster(eye,goal.clone().sub(eye).normalize(),0,eye.distanceTo(goal))
  function cast() {
    const meshes=view.draw(state)
    for (const mesh of meshes) mesh.geometry.computeBoundingSphere()
    return ray.intersectObjects(meshes,false)
  }
  const initial=chunkById(first)
  applyDamage(state,first,initial.hp-1)
  assert.equal(view.draw(state).length,0)
  applyDamage(state,first,1)
  const hit=firstStructure(eye,goal,state.damageChunks)
  assert.equal(hit.id,second)
  assert.ok(cast().some(o=>Math.abs(o.point.z-hit.z)<.01))
  applyDamage(state,second,chunkById(second).hp)
  assert.equal(firstStructure(eye,goal,state.damageChunks),null)
  assert.equal(cast().length,0)
  view.model.dispose()
})

test('a costly near breach keeps existing sections visible while later cuts are deferred',t=>{
  const {scene,camera,model}=fixture()
  t.after(()=>model.dispose())
  // Simulate one expensive section exceeding the generation budget.
  let clock=0
  t.mock.method(performance,'now',()=>clock+=2)
  const {base}=gridOf(boxes[0])
  const box=chunkById(base),building=chunkById(first),lower=chunkNeighbor(first,8)
  const state={damageChunks:[[base,box.hp]]}
  function check() {
    model.update(1,.016,camera,{},state)
    const shell=scene.children[0].geometry
    const p=shell.attributes.position
    let deck=0,tower=0
    for (let i=0;i<shell.drawRange.count*2/3;i++) {
      if (Math.abs(p.getX(i)-box.x)<box.w) deck++
      if (Math.abs(p.getX(i)-building.x)<building.w) tower++
    }
    return {deck,tower}
  }
  const {deck}=check()
  assert.ok(deck)
  state.damageChunks=[...state.damageChunks,[lower,building.hp],[first,building.hp]]
  const opening=check()
  assert.ok(opening.tower>0)
  assert.equal(opening.deck,deck)
  const complete=check()
  assert.ok(complete.tower>opening.tower)
  assert.equal(complete.deck,deck)
  assert.deepEqual(check(),complete)
})

test('restored damage reconstructs the same surfaces, stays bounded and releases local state',()=>{
  const {scene,camera,rooms,patina,model,draw}=fixture()
  for (const mesh of scene.children) {
    assert.ok(!mesh.visible && mesh.geometry.hasAttribute('position'))
  }
  const a={damageChunks:[[first,chunkById(first).hp]]}
  function values() {
    return draw(a).map(mesh=>{
      const g=mesh.geometry
      assert.equal(mesh.material.uniforms.rooms.value,rooms)
      return g.getAttribute('position').data.array.slice(0,g.drawRange.count/6*4*stride)
    })
  }
  const start=values()
  assert.equal(start.length,2)
  for (const data of start) assert.ok(data.every(Number.isFinite))
  camera.position.set(-35,3,35)
  const deck={damageChunks:[]}
  for (const box of boxes) {
    const {base,end}=gridOf(box)
    for (let i=base;i<end;i++) applyDamage(deck,i,255)
  }
  model.setQuality(0)
  const meshes=draw(deck)
  assert.equal(meshes.length,2)
  for (const mesh of meshes) assert.ok(mesh.geometry.drawRange.count<=32768*1.5)
  model.clear()
  assert.ok(scene.children.every(mesh=>!mesh.visible))
  camera.position.copy(eye)
  model.setQuality(2)
  assert.deepEqual(values(),start)
  let disposed=false
  rooms.addEventListener('dispose',()=>disposed=true)
  patina.addEventListener('dispose',()=>disposed=true)
  model.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(disposed,false)
})

test('superficial hits do not resubmit intact interiors or leave stale distant geometry',()=>{
  const {model,camera,draw}=fixture()
  const state={damageChunks:[]}
  applyDamage(state,first,chunkById(first).hp)
  const version=()=>draw(state).map(m=>m.geometry.getAttribute('position').data.version)
  const prior=version()
  applyDamage(state,second,1)
  assert.deepEqual(version(),prior)
  camera.position.set(420,90,-300)
  assert.equal(draw(state).length,0)
  camera.position.copy(eye)
  assert.ok(version().every((v,i)=>v>prior[i]))
  model.dispose()
})

test('collapsed sectionLost bay renders full rubble hull and radial lining pull seals edge bores', async ()=>{
  const {cutChannel}=await import('./impact-channel.mjs')
  const {lining}=await import('./ruins-section.mjs')
  const {model,camera,draw}=fixture()
  const cell=chunkById(first), above=chunkNeighbor(first,4)
  const list=cutChannel(cell,undefined,{x:cell.x,y:cell.y,z:cell.z-20},{x:cell.x,y:cell.y,z:cell.z-cell.d/2},8,cell.hp,true)
  camera.position.set(cell.x,cell.y,cell.z-18)
  const collapsed={damageChunks:[[first,cell.hp,list],[above,chunkById(above).hp]].sort((a,b)=>a[0]-b[0])}
  const meshes=draw(collapsed)
  assert.equal(meshes.length,2)
  assert.ok(meshes[0].geometry.drawRange.count>0)
  // Edge bore near +X corner still produces finite quads via radial pull.
  const m=new Masonry(), shape=envelope(cell)
  const edgeList=cutChannel(cell,undefined,{x:cell.x+cell.w*.42,y:cell.y,z:cell.z-20},{x:cell.x+cell.w*.42,y:cell.y,z:cell.z-cell.d/2},8,cell.hp,true)
  lining(m,cell,edgeList,shape,false)
  const verts=m.take()
  assert.ok(verts.length>0 && verts.every(Number.isFinite))
  model.dispose()
})
