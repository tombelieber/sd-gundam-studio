import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Scene,Texture} from 'three'
import {freeAirspace} from './free-airspace.mjs'
import {floorAt,obstruction} from './map.mjs'
import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'
import {shelteredTraffic} from './roads-through.mjs'
import {deckY,fortressRoads,roofY,section} from './roads-shelter.mjs'
import {roads} from './roads.mjs'

const near=(a,b,epsilon=1e-6)=>assert.ok(Math.abs(a-b)<epsilon,a+' vs '+b)
const {north,south,open,passages,cover,bend}=fortressRoads()
const air=freeAirspace()

test('the four entrances admit lane-height fire, with separate side panels, roofs and walkways',()=>{
  for(const path of [north,south]){
    for(const at of path===south?[path.at(-1).s]:[0,path.at(-1).s]){
      const a={...section(path,at),y:1.1}
      const b={...section(path,at?at-5:5),y:1.1}
      near(obstruction(a,b,.025,[],air),1)
      near(obstruction(a,{...a,y:2.5},0,[],air),(roofY-.42-1.1)/1.4)
    }
    const p=section(path,17)
    near(floorAt(p.x,p.z,0,[],Infinity,3.2,air),roofY)
    assert.ok(floorAt(p.x,p.z,0,[])<roofY)
    const side={x:p.x+2*p.dx,z:p.z+2*p.dz,y:1.1}
    near(obstruction({...p,y:1.1},side,0,[],air),.479)
  }
  const p=cover.at(-1),q=section(cover,p.s-5)
  near(obstruction({...p,y:1.1},{...q,y:1.1},.025,[],air),1)
  for(const {outline,h} of passages){
    const avg=i=>outline.reduce((n,p)=>n+p[i]/outline.length,0)
    near(floorAt(avg(0),avg(1),0,[],Infinity,3.2,air),h)
  }
})

test('the uncovered approach reaches the existing road datums without a jump',()=>{
  near(open[0].y,2.798)
  near(open.at(-1).y,deckY)
  for(let i=1;i<open.length;i++){
    const a=open[i-1],b=open[i]
    assert.ok(a.y>=b.y&&a.y-b.y<.086)
    const p=section(open,(a.s+b.s)/2)
    near(floorAt(p.x,p.z,0,[],Infinity,3.2,air),p.y,.044)
  }
})

test('each sheltered route extends inside its portal without changing the original route',()=>{
  const network=streetNetwork(roadLines)
  for(const [x,z,end] of [[600.2,-41.6,-1],[538.1,-7.9,-1],[570.6,-32.7,0],[541.8,3.4,0]]){
    const r=network.find(road=>road.path.at(end).x===x&&road.path.at(end).z===z)
    const base={...r,right:730,left:480,top:-70,bottom:70,cars:[]}
    const [next]=shelteredTraffic([base])
    assert.notEqual(next,base)
    assert.ok(next.length>base.length+7)
    assert.equal(base.path,r.path)
    const path=next.path
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i]
      near(b.s-a.s,Math.hypot(b.x-a.x,b.z-a.z))
      assert.ok(b.s>a.s&&Number.isFinite(b.dx+b.dz))
    }
    near(path.at(-1).s,next.length)
  }
})

test('the enclosure is one local flight mesh and remains hidden on returning to Circuit',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),pavement=new Texture()
  const network=roads(scene,pavement)
  const find=()=>scene.getObjectByName('Fortress Hill • acoustic enclosure')
  const draw=state=>network.update(0,1/60,camera,{},state)
  try {
    draw({flight:true})
    assert.equal(find(),undefined)
    draw({flight:true,airspace:air})
    const mesh=find()
    assert.ok(mesh.visible&&mesh.isMesh&&!Array.isArray(mesh.material))
    const geo=mesh.geometry
    assert.ok(geo.index.count<36000)
    assert.ok(geo.getAttribute('position').array.every(Number.isFinite))
    draw({flight:true})
    assert.ok(!mesh.visible)
    draw({flight:true,airspace:air})
    assert.equal(find(),mesh)
  }finally{
    network.dispose()
    pavement.dispose()
  }
  assert.equal(find(),undefined)
})

test('the southwest roof follows both old deck and covered bend, with a shared end cut',()=>{
  const join=cover.findIndex(p=>p.x===498&&p.z===53.6)
  assert.ok(join>0&&bend.length>=22)
  for(const path of [cover,bend]){
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i]
      near(b.s-a.s,Math.hypot(b.x-a.x,b.z-a.z))
      near(floorAt(b.x,b.z,0,[],Infinity,3.2,air),roofY)
    }
  }
  for(const key of ['x','y','z','dx','dz'])near(bend[0][key],cover[join][key])
  const r=streetNetwork(roadLines.filter(r=>r.points[0][0]===477.6&&r.points[0][1]===79.1))[0]
  for(const k of ['x','y','z','dx','dz'])near(bend.at(-1)[k],r.path[0][k])
  near(cover.at(-1).s,99.37,.02)
  const target=section(bend,13)
  const shot=(area)=>obstruction({...target,y:4},{...target,y:0},0,[],area)
  near(shot(),1)
  near(4*(1-shot(air)),roofY)
})

test('roads.prepareFlightAsync compiles both enclosure and hidden zero-instance street glow, then restores visibility/instanceCount', async () => {
  const scene = new Scene(), camera = new PerspectiveCamera(), pavement = new Texture()
  const network = roads(scene, pavement)
  try {
    const glow = scene.getObjectByName('Street light · contact, beams, rain reflections')
    assert.ok(glow, 'Expected Street light glow mesh')
    glow.visible = false
    glow.geometry.instanceCount = 0

    const seen = []
    const renderer = {
      async compileAsync(obj) {
        seen.push({
          name: obj.name,
          visible: obj.visible,
          frustumCulled: obj.frustumCulled,
          instanceCount: obj.geometry?.instanceCount,
        })
      },
    }
    await network.prepareFlightAsync(renderer, camera)

    const encRec = seen.find(s => s.name === 'Fortress Hill • acoustic enclosure')
    const glowRec = seen.find(s => s.name === 'Street light · contact, beams, rain reflections')
    assert.ok(encRec && encRec.visible === true && encRec.frustumCulled === false, 'enclosure must be visible with frustumCulled=false during compileAsync')
    assert.ok(glowRec && glowRec.visible === true && glowRec.frustumCulled === false && glowRec.instanceCount >= 1, 'street glow must be visible with frustumCulled=false and instanceCount >= 1 during compileAsync')

    // Restored cleanly after compileAsync
    const enc = scene.getObjectByName('Fortress Hill • acoustic enclosure')
    assert.equal(enc.visible, false)
    assert.equal(enc.frustumCulled, true)
    assert.equal(glow.visible, false)
    assert.equal(glow.geometry.instanceCount, 0)
  } finally {
    network.dispose()
    pavement.dispose()
  }
})
