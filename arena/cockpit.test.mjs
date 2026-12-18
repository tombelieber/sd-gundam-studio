import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Euler, MathUtils, PerspectiveCamera, Scene, Vector3, Vector4} from 'three'
import {cockpit,helmetMotion,prepareDisplay} from './cockpit.mjs'
import {consoleLayout,cabin} from './cockpit-frame.mjs'
import {weaponLight} from './cockpit-coating.mjs'
import {projector,tracker} from './cockpit-optic.mjs'
import {reliefMap} from './cockpit-depth.mjs'
import {glazing} from './cockpit-glass.mjs'
import {pillar,sill,consoleShell} from './cockpit-shell.mjs'
import {readings} from './cockpit-screen.mjs'

const p={id:0,yaw:0,vx:0,vy:0,vz:0,y:7,hp:34,maxHp:100,boost:23.1,target:-1}
const dt=1/60

test('machined instruments fit the close frustum and keep the sight open',()=>{
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  let triangles=0
  for(const build of [pillar,sill,consoleShell,projector]){
    const g=build()
    const {position,normal,finish}=g.attributes
    const index=g.index.array
    assert.equal(normal.count,position.count)
    assert.equal(finish.count,position.count)
    for(let i=0;i<position.count;i++){
      assert.ok(Math.abs(a.fromBufferAttribute(normal,i).length()-1)<.0001)
      a.fromBufferAttribute(position,i)
      assert.ok(cabin.eye-a.z>200&&cabin.eye-a.z<2200)
      if(build===pillar)assert.ok(a.x<-.58*cabin.halfWidth)
      else assert.ok(a.y<-.57*cabin.halfHeight)
    }
    for(let i=0;i<index.length;i+=3){
      a.fromBufferAttribute(position,index[i])
      b.fromBufferAttribute(position,index[i+1])
      c.fromBufferAttribute(position,index[i+2])
      assert.ok(b.sub(a).cross(c.sub(a)).lengthSq()>1e-6)
    }
    triangles+=index.length/3*(build===pillar?2:1)
    g.dispose()
  }
  assert.ok(triangles<20000)
})

test('optical crown stands proud of the shaded back plate',()=>{
  const shell=consoleShell(),scope=projector()
  const depth=reliefMap([scope,shell])
  const {width,data}=depth.image
  const at=(x,y)=>data[x+width*y]
  assert.ok(at(320,148)>at(260,148))
  assert.equal(at(320,254),0)
  depth.dispose()
  shell.dispose()
  scope.dispose()
})

test('physical scope filters concealed contacts and only brackets actual locks',()=>{
  const scan=tracker()
  const me={...p,x:0,y:0,z:24,team:0,target:5}
  const foe={...me,id:5,team:1,z:6}
  const state={players:[me,{...me,id:2},foe,{...foe,id:6,hp:0},{...foe,id:7,y:134}]}
  const step=(reduced=false)=>scan.update(me,state,[],dt,reduced,false,0)
  step()
  assert.equal(scan.blips.filter(b=>b.w>0).length,1)
  assert.equal(scan.blips[0].z,1)
  assert.ok(scan.blips[0].y<0)
  assert.ok(scan.activation.z>.9)
  me.target=-1
  step()
  assert.equal(scan.blips[0].z,0)
  me.x=foe.x=18
  step()
  assert.equal(scan.blips.filter(b=>b.w>0).length,0)
  me.x=foe.x=0
  me.target=5
  step(true)
  const before=scan.activation.x
  assert.ok(before>.82)
  step(true)
  assert.equal(scan.activation.x,before)
  assert.equal(scan.activation.z,0)
})

test('multi-target brackets follow actual releases, visibility, immunity and expiry',()=>{
  const scan=tracker()
  const me={...p,x:0,y:0,z:24,team:0}
  const target={...me,id:5,team:1,z:6}
  const state={players:[me,target,{...target,id:6,x:3},{...target,id:7,x:-3}]}
  const emit=(type,id)=>({type,id:0,weapon:type==='burst'?4:6,target:id})
  const count=()=>scan.blips.filter(b=>b.w>0&&b.z>0).length
  const step=(events=[])=>scan.update(me,state,events,.1,false,false,0)
  step([emit('prime',5),emit('prime',6)])
  assert.equal(count(),0)
  step([emit('missile',5),emit('missile',6),emit('missile',-1)])
  assert.equal(count(),2)
  state.players[2].invuln=.2
  step()
  assert.equal(count(),1)
  for(let i=0;i<4;i++)step()
  assert.equal(count(),0)
  step([emit('burst',5),emit('burst',7)])
  assert.equal(count(),2)
  state.players[3].hp=0
  step()
  assert.equal(count(),1)
  scan.update(me,state,[],dt,false,true,0)
  assert.equal(count(),0)
})

test('a sustained lock gives a second sweep one second after acquisition',()=>{
  const scan=tracker()
  const me={...p,x:0,y:0,z:24,team:0,target:5}
  const state={players:[me,{...me,id:5,team:1,z:6}]}
  const update=(step,fresh=false)=>scan.update(me,state,[],step,false,fresh,0)
  update(.05,true)
  assert.ok(scan.activation.z>.9)
  for(let i=0;i<17;i++)update(.05)
  assert.equal(scan.activation.z,0)
  for(let i=0;i<3;i++)update(.05)
  assert.ok(scan.activation.z>.9)
  me.target=-1
  update(.05,true)
  assert.equal(scan.activation.z,0)
})

test('pedestal clears the HUD corners and keeps the touch strip accessible',()=>{
  for(const [w,h] of [[320,568],[768,520],[1024,768],[1440,900],[2560,1080]]){
    const {scale}=consoleLayout(w,h)
    const projected=615*h*scale/(2*cabin.halfHeight*(1-43*scale/cabin.eye))
    assert.ok(projected<w*.39)
  }
  for(const [w,h,top] of [[390,844,788],[768,520,450],[1194,834,742]]){
    const {scale,y}=consoleLayout(w,h,{top,width:312})
    const px=h/(2*cabin.halfHeight)
    const center=h/2+(375.5*scale-y)*px
    assert.ok(center+74*scale*px<top)
    assert.ok(center-98*scale*px>h*.77)
  }
})

test('telemetry uses the flight HUD scale and true heading through north',()=>{
  const {degToRad:r}=MathUtils
  const attitude=new Euler(r(19),r(-90),r(-6),'YXZ')
  assert.deepEqual(readings({...p,vx:3,vy:-4},attitude),{
    speed:90,altitude:50,heading:90,climb:-20,health:34,boost:23,hud:'NAV'
  })
  for(const [yaw,heading] of [[1,359],[.2,0],[0,0],[-359.9,0],[270,90]]){
    assert.equal(readings(p,new Euler(0,r(yaw),0)).heading,heading)
  }
  const aim={...p,target:0}
  assert.equal(readings(aim,attitude).hud,'LOCK')
  assert.equal(readings(aim,attitude,false).hud,'NAV')
  assert.equal(readings({...aim,guard:1},attitude).hud,'GRD')
  assert.equal(readings({...aim,stow:1},attitude).hud,'SAFE')
})

test('cockpit moves on local recoil and incoming hits, then settles',()=>{
  const motion=helmetMotion()
  const fire={type:'shot',weapon:2,id:p.id,hand:1}
  assert.equal(motion.update(p,dt,[{...fire,id:1}]).light,0)
  const first=motion.update(p,dt,[fire])
  assert.ok(first.head.x>0&&first.head.z>0&&first.light>0)
  assert.ok(motion.update(p,dt,[{...fire,hand:2}]).head.x<0)
  const hit={type:'hit',id:1,target:p.id}
  const blocked=motion.update(p,dt,[{...hit,blocked:true}]).alarm
  assert.ok(blocked>0&&blocked<motion.update(p,dt,[hit]).alarm)
  for(let i=0;i<60;i++)motion.update(p,dt,[])
  assert.ok(motion.update(p,dt,[]).head.length()<.001)
  const reduced=motion.update({...p,vy:19},dt,[hit,fire],true)
  assert.equal(reduced.head.length()+reduced.lean+reduced.light+reduced.alarm,0)
  motion.reset()
  const moving={...p,vx:30,vy:20,vz:-30}
  const wrapped=motion.update({...moving,yaw:Math.PI-.0001},dt,[])
  const lean=motion.update({...moving,yaw:-Math.PI+.0001},dt,[]).lean
  assert.ok(Math.abs(lean-wrapped.lean)<.002)
})

test('live muzzle energy tracks the side seen by the pilot and clears on quiet frames',()=>{
  const view=new PerspectiveCamera()
  view.position.set(152,12,70)
  view.updateMatrixWorld()
  const lamps={
    strength:{value:.58},lightCount:{value:1},
    lightPoint:{value:[new Vector4(153,12,69,1)]},
    lightColor:{value:[new Vector4(.02,1,.6,1)]},
    pulseLight:{value:[new Vector4(151,12,69,0)]}
  }
  const {update,left,right}=weaponLight()
  update(view,lamps,false)
  assert.ok(right.y>left.y&&right.y>right.x)
  lamps.lightCount.value=0
  lamps.pulseLight.value[0].w=1
  update(view,lamps,false)
  assert.ok(left.x>right.x&&left.x>left.y)
  update(view,lamps,true)
  assert.equal(left.length()+right.length(),0)
})

test('display preparation uploads without clearing, and restores the target after an error',async()=>{
  const target={},view={},scene={}
  const initial={target,face:2,mip:1,scissor:[5,7,17,27],enabled:false}
  const current={...initial}
  let calls=0
  const renderer={
    autoClear:true,
    getRenderTarget:()=>current.target,
    getActiveCubeFace:()=>current.face,
    getActiveMipmapLevel:()=>current.mip,
    setRenderTarget:(target,face=0,mip=0)=>Object.assign(current,{target,face,mip}),
    getScissor:rect=>rect.fromArray(current.scissor),
    getScissorTest:()=>current.enabled,
    setScissor:(...v)=>{current.scissor=v[0]?.isVector4?v[0].toArray():v},
    setScissorTest:v=>{current.enabled=v},
    async compileAsync(a,b){
      assert.equal(a,scene)
      assert.equal(b,view)
      assert.equal(current.target,null)
      await Promise.resolve()
      assert.equal(current.target,target)
    },
    render(){
      assert.equal(current.target,null)
      assert.equal(current.enabled,true)
      assert.deepEqual(current.scissor,[0,0,0,0])
      assert.equal(this.autoClear,false)
      if(++calls===2)throw new Error('interrupted upload')
    }
  }
  await prepareDisplay(renderer,scene,view)
  assert.equal(calls,1)
  assert.deepEqual(current,initial)
  await assert.rejects(prepareDisplay(renderer,scene,view),/interrupted upload/)
  assert.deepEqual(current,initial)
  assert.equal(renderer.autoClear,true)
})

test('inactive or downed pilots allocate no foreground and never clear world depth',()=>{
  const scene=new Scene(),pod=cockpit(scene)
  pod.setQuality(0)
  pod.update(false)
  pod.render(null)
  pod.update(true,0,dt,null,null,{hp:0})
  pod.render(null)
  assert.equal(scene.children.length,0)
  pod.dispose()
})

test('wet canopy density follows graphics quality without reallocating geometry',()=>{
  const glass=glazing({})
  const drops=glass.rain.geometry
  let last=0
  for(const q of [0,1,2]){
    glass.setQuality(q)
    assert.equal(glass.visor.visible,q>0)
    assert.equal(glass.rain.geometry,drops)
    assert.ok(drops.instanceCount>last)
    assert.ok(drops.instanceCount<=drops.getAttribute('bead').count)
    last=drops.instanceCount
  }
  glass.dispose()
})

test('rapid cockpit recoil is smooth, frame-rate invariant, bounded and deduplicates volleys',()=>{
  const checkpoints=(hz)=>{
    const m=helmetMotion(),out=[],step=1/hz,gap=hz/5,mark=hz/10
    let hand=1
    for(let i=0;i<hz;i++){
      const ev=i%gap===0?[{type:'shot',weapon:2,id:p.id,hand}]:[]
      if(ev.length)hand=3-hand
      const res=m.update(p,step,ev,false)
      if((i+1)%mark===0)out.push({head:res.head.clone(),lean:res.lean})
    }
    return out
  }
  const at60=checkpoints(60),at240=checkpoints(240)
  assert.equal(at60.length,at240.length)
  for(let i=0;i<at60.length;i++){
    assert.ok(at60[i].head.distanceTo(at240[i].head)<1e-6)
    assert.ok(Math.abs(at60[i].lean-at240[i].lean)<1e-6)
  }

  // Smooth multi-frame rise at 240 Hz without instant teleport.
  const fine=helmetMotion()
  const f1=fine.update(p,1/240,[{type:'shot',weapon:2,id:p.id,hand:1}],false).head.z
  const f2=fine.update(p,1/240,[],false).head.z
  fine.update(p,1/240,[],false)
  const f4=fine.update(p,1/240,[],false).head.z
  assert.ok(f1>0&&f1<f2&&f2<f4)

  // Center follow-up weapon does not snap residual lateral recoil to zero.
  const center=helmetMotion()
  const x1=center.update(p,dt,[{type:'shot',weapon:2,id:p.id,hand:1}],false).head.x
  const x2=center.update(p,dt,[{type:'shot',weapon:5,id:p.id}],false).head.x
  assert.ok(x2>.3&&x2<x1)

  // Single-hand counter rifles match light rifle recoil and keep side bias without explicit hand.
  const r2=helmetMotion().update(p,dt,[{type:'shot',weapon:2,id:p.id,hand:1}],false)
  const r9=helmetMotion().update(p,dt,[{type:'shot',weapon:9,id:p.id}],false)
  const r10=helmetMotion().update(p,dt,[{type:'shot',weapon:10,id:p.id}],false)
  const r5=helmetMotion().update(p,dt,[{type:'shot',weapon:5,id:p.id}],false)
  assert.ok(r2.head.distanceTo(r9.head)<1e-9&&r9.light===r2.light)
  assert.ok(Math.abs(r10.head.x+r9.head.x)<1e-9&&r9.head.z<r5.head.z)

  // Multi-target bursts deduplicate within one frame; shots after land still register and stay bounded.
  const one=helmetMotion().update(p,dt,[{type:'burst',weapon:4,id:p.id,target:1}],false)
  const many=helmetMotion().update(p,dt,[1,2,3,4].map(target=>({type:'burst',weapon:4,id:p.id,target})),false)
  assert.ok(one.head.distanceTo(many.head)<1e-9&&one.light===many.light)

  const landOnly=helmetMotion().update(p,dt,[{type:'land',id:p.id}],false)
  const landShot=helmetMotion().update(p,dt,[{type:'land',id:p.id},{type:'shot',weapon:2,id:p.id,hand:1}],false)
  assert.ok(landShot.head.z>landOnly.head.z&&landShot.head.z<=13)

  // Toggling reduced motion mid-recoil clears residual helmet impulse cleanly.
  const toggle=helmetMotion()
  toggle.update(p,dt,[{type:'shot',weapon:5,id:p.id}],false)
  const quiet=toggle.update(p,dt,[],true)
  assert.equal(quiet.head.length()+quiet.lean+quiet.light+quiet.alarm,0)
  assert.equal(toggle.update(p,dt,[],false).head.length(),0)
})
