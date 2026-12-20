import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene,PerspectiveCamera,Vector3 } from 'three'
import { flight } from './fx-flight.mjs'
import { actions } from './fx-actions.mjs'
import { applyDamage,chunkById } from './destruction.mjs'

function setup(){
  const scene=new Scene(),camera=new PerspectiveCamera()
  camera.position.set(0,8,23)
  const p={x:0,y:0,z:0,vx:0,vy:0,vz:0,yaw:0,id:0,team:0,hp:380,invuln:0}
  const state={players:[p],damageChunks:[]}
  const sockets={jetL:new Vector3(.2,1.9,.6),jetR:new Vector3(-.2,1.6,.6)}
  let lines,sprites,rings
  const engine=flight(scene,{
    line:(a,b,w,end,tint,power)=>lines.push({w,power,length:a.distanceTo(b),y:Math.max(a.y,b.y)}),
    sprite:(a,w,h,tint,power)=>sprites.push({w,h,power,p:a.clone()}),
    ring:(a,r,w,tint,power)=>rings.push({r,w,power,y:a.y})
  },(_,name)=>sockets[name])
  function draw(change={},t=1,reduced=false){
    lines=[];sprites=[];rings=[]
    Object.assign(p,change)
    engine.update(state,p,t,camera,reduced)
    return {lines,sprites,rings}
  }
  return {engine,draw,state,sockets}
}

test('idle, running and strafing show two small nozzle lights without an exhaust cone',()=>{
  const {draw,engine,sockets}=setup()
  for(const move of [{},{vz:-10.5},{vx:10.5,vz:0},{y:38,vx:0}]){
    const {lines,sprites}=draw(move)
    assert.equal(lines.length,0)
    assert.equal(sprites.length,2)
    assert.deepEqual(sprites.map(s=>s.p),[sockets.jetL,sockets.jetR])
    assert.ok(sprites.every(s=>s.w<=.16&&s.power<.53))
  }
  assert.notEqual(draw({},1).sprites[0].power,draw({},2).sprites[0].power)
  assert.equal(draw({},1,true).sprites[0].power,draw({},2,true).sprites[0].power)
  engine.dispose()
})

test('the spawn protection cue uses orbiting 3D arcs/sparks below the knee and fades before expiry',()=>{
  const {draw,engine}=setup()
  const {rings,lines,sprites}=draw({invuln:1})
  assert.equal(rings.length,0)
  assert.equal(lines.length,4)
  assert.ok(sprites.length>=4)
  assert.ok(lines.every(l=>l.y<.75))
  const fading=draw({invuln:.1})
  assert.ok(fading.lines[0].power<lines[0].power)
  assert.equal(draw({invuln:0}).lines.length,0)
  engine.dispose()
})

test('cruise and ascent retain separate exhaust lengths and boost keeps full thrust',()=>{
  const {draw,engine}=setup()
  const up=draw({y:10,vy:16})
  const cruise=draw({y:16,vy:0,vz:-21})
  const dash=draw({y:0,dashing:true,vz:-28})
  assert.ok(up.lines[0].length>1)
  assert.ok(cruise.lines[0].length>1&&cruise.lines[0].length<1.6)
  assert.ok(dash.lines[0].length>2.9)
  assert.ok(dash.sprites[0].power>1)
  assert.equal(draw({y:0,dashing:false,vz:-10.5}).lines.length,0)
  engine.dispose()
})

test('powered flight resumes as soon as a supporting rooftop is demolished',()=>{
  const {state,draw,engine}=setup()
  const c=chunkById(1)
  assert.equal(draw({x:c.x,y:c.y+c.h*.5,z:c.z,vz:-9}).lines.length,0)
  applyDamage(state,c.id,c.hp)
  assert.ok(draw().lines.length>0)
  engine.dispose()
})

test('high dashes carry condensation on the pressure front instead of throwing up dust',()=>{
  const plumes=[]
  const {dash}=actions({
    line(){},ring(){},sprite:(p,w,h,c,power)=>plumes.push({p:p.clone(),w,power})
  })
  const e={type:'dash',to:new Vector3(0,44,0),forward:new Vector3(0,0,-1),
    right:new Vector3(1,0,0),ground:-2.6,enemy:false,seed:41}
  dash(e,.09)
  assert.ok(plumes.length>0)
  assert.ok(plumes.every(p=>p.w<1&&p.power<.12))
  assert.ok(plumes.some(s=>s.p.y>46))
  plumes.length=0
  e.ground=e.to.y=0
  dash(e,.09)
  assert.ok(plumes.every(s=>s.p.y<.5&&s.w>1))
})

test('wing trails taper out as the high-speed pilot overtakes the chase camera',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera()
  const p={x:0,y:30,z:0,vx:0,vy:0,vz:-70,yaw:0,team:0,id:0,hp:420,dashing:true}
  const state={players:[p]}
  const tip=new Vector3()
  const history=[]
  const engine=flight(scene,{sprite(){},ring(){},line(a,b,wa,wb,color,start,end){
    if(a.x!==0||a.y<29.6||a.y>30)return
    history.push({distance:b.distanceTo(camera.position),end})
  }},(_,name)=>name.startsWith('wing')?tip:null)
  for(let i=0;i<=14;i++){
    p.z=-70*i/60
    tip.set(0,30,p.z)
    camera.position.set(0,30,p.z+9)
    engine.update(state,p,i/60,camera)
  }
  assert.ok(history.some(p=>p.distance>7.8&&p.end>.1))
  assert.ok(history.some(p=>p.distance<2.7))
  assert.ok(history.every(p=>p.distance>=2.7||p.end===0))
  engine.dispose()
})
