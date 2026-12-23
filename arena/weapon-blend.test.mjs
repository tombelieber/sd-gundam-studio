import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three'
import { edgeOptics } from './armament-optics-trim.mjs'
import { capture } from './articulation.mjs'
import { arsenal } from './arsenal.mjs'
import { gestures, contactTime } from './gesture.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { weaponBlend, setRigCombatState } from './weapon-blend.mjs'
import fs from 'node:fs'
import { armTravel, gripWeight, transferGrip } from './weapon-blend-steps.mjs'

test('opposite rifle is raised before the next shot at any presentation rate',()=>{
  const next=arsenal[2].recovery
  assert.equal(gripWeight(0,true,false),1)
  assert.equal(gripWeight(.04,true,false),1)
  assert.ok(gripWeight(.04,false,true)>.11)
  assert.ok(Math.abs(gripWeight(next,true,false)-.11)<1e-8)
  assert.ok(Math.abs(gripWeight(next,false,true)-.88)<1e-8)
  for(const hz of [30,60,120]){
    let active=1,other=.11
    for(let i=1;i<=Math.ceil(next*hz);i++){
      const a=gripWeight(i/hz,true,false),b=gripWeight(i/hz,false,true)
      assert.ok(a<=active&&b>=other)
      assert.ok((active-a)*hz<8&&(b-other)*hz<6)
      active=a;other=b
    }
  }
})

test('grip transfer is continuous and traverses every authored endpoint in either direction',()=>{
  for(const linked of [true,false]){
    let prev=0
    assert.equal(transferGrip(0,linked),0)
    for(let i=1;i<=240;i++){
      const t=transferGrip(i/240,linked)
      assert.ok(t>prev&&t-prev<.03)
      prev=t
    }
    assert.equal(prev,1)
  }
})

function armature(){
  const n={}
  for(const side of ['L','R']){
    const joint=(name,parent)=>{
      const b=new Bone()
      b.name=name+'.'+side
      b.position.set(side==='L'?.3:-.3,-.81,.02)
      parent?.add(b)
      n[b.name]=b
      return b
    }
    const upper=joint('Upper arm')
    const elbow=joint('Elbow',upper)
    joint('Guard',elbow)
    joint('Set',joint('Wrist',elbow))
  }
  return n
}

test('counter anticipation keeps the field mounted and the docked rifle seated',()=>{
  for(const guard of [true,false])for(const side of ['L','R']){
    const n=armature(),parts=Object.values(n),j=armTravel(n)
    const pose=capture(parts)
    for(const v of Object.values(pose))v[1].setFromAxisAngle({x:0,y:0,z:1},.61)
    const b=n[(guard?'Guard.':'Set.')+side]
    b.updateWorldMatrix(true,false)
    const previous=b.matrixWorld.clone()
    j.stage(side,pose,guard,.55)
    b.updateWorldMatrix(true,false)
    assert.ok(n['Upper arm.'+side].quaternion.angleTo(new Quaternion())>.08)
    assert.ok(b.matrixWorld.elements.every((x,i)=>Math.abs(x-previous.elements[i])<1e-9))
  }
})

test('composed wrist and elbow take a bounded arc despite opposing parent rotations',()=>{
  const n=armature(),parts=Object.values(n),j=armTravel(n)
  const start=capture(parts)
  n['Upper arm.R'].rotateY(2.3)
  n['Elbow.R'].rotateZ(-1.85)
  n['Wrist.R'].rotateX(2.15)
  j.mix(start,.17)
  for(const name of ['Upper arm.R','Elbow.R','Wrist.R']){
    const q=n[name].getWorldQuaternion(new Quaternion())
    assert.ok(q.angleTo(new Quaternion())<=.171)
  }
})

test('a combo advances from contact, with no linked split or premature discharge',()=>{
  const p={id:0,weapon:5},g=gestures()
  g.event({id:0,type:'prime',weapon:5},p,[p],false)
  assert.equal(g.sample(p).act.commit,1)
  g.event({id:0,type:'shot',weapon:5},p,[p],false)
  assert.equal(g.sample(p).act.time,contactTime('link'))
  for(let i=0;i<31;i++){
    const act=g.sample(p).act
    assert.ok(act.time>=6.018&&act.time<6.11)
    g.tick(p,1/60)
  }
  p.weapon=1
  for(const [i,key] of ['cut','back','finish'].entries()){
    g.event({id:0,type:'slash',weapon:1,combo:i+1},p,[p],false)
    const act=g.sample(p).act
    assert.equal(act.time,contactTime(key))
    assert.equal(act.commit,1)
  }
})

test('counter from a two-panel guard clears the firing arm on the same tick',()=>{
  for(const side of [1,2]){
    const mesh={userData:{}},pose=sortiePose({mesh,bones:[],byName:{}},{poses:{}})
    const p={id:0,weapon:2,guard:3}
    const frame=()=>pose.animate(p,1/60,0,false,0,0,0,0,0,false)
    for(let i=0;i<12;i++)frame()
    p.guard=side
    p.weapon=8+side
    pose.event({type:'shot',id:0,weapon:p.weapon},p,[p],false)
    frame()
    const f=mesh.userData.gear
    assert.equal(f.panels[side===1?'L':'R'],1)
    assert.equal(f.panels[side===1?'R':'L'],0)
    assert.equal(f.counter,contactTime(side===1?'rifleR':'rifleL'))
  }
})

test('ready-stance weapons fire directly from contact with no retract/re-launch cycle',()=>{
  for(const [weapon,type,key,span] of [[6,'missile','drones',0.3],[3,'missile','salvo',0.3],[4,'burst','all',0.3],[7,'shot','rails',0.62],[8,'shot','beam',0.3]]){
    const p={id:0,weapon},g=gestures(true)
    const base=contactTime(key)
    g.event({id:0,type,weapon},p,[p],false)
    for(let i=0;i<60;i++){
      const act=g.sample(p).act
      if(!act)break
      assert.ok(act.time>=base-1e-6&&act.time<=base+span,`${key} drifted to ${act.time} (contact=${base})`)
      g.tick(p,1/60)
    }
  }
})

test('DRAGOON standby & fire ignite all 8 Wings of Light and aim all 8 pods forward without retract',()=>{
  const bones=[],byName={}
  const add=(name,parent)=>{
    const b=new Bone()
    b.name=name
    parent?.add(b)
    bones.push(b)
    byName[name]=b
    return b
  }
  const body=add('ZGMF-X20A',null)
  add('Helmet',body)
  add('Pelvis',body)
  for(const side of ['L','R']){
    const s=side==='L'?1:-1
    const upper=add('Upper arm.'+side,body)
    const elbow=add('Elbow.'+side,upper)
    add('Guard.'+side,elbow)
    const wrist=add('Wrist.'+side,elbow)
    add('Set.'+side,wrist)
    add('Bloom.'+side,wrist)
    for(let i=0;i<4;i++){
      const fan=add('Fan'+i+'.'+side,body)
      fan.rotation.set(0,0,s*(.8+i*.3))
      const veil=add('Veil'+i+'.'+side,fan)
      veil.scale.setScalar(0)
      const plume=add('Plume'+i+'.'+side,fan)
      plume.position.set(s*2,-i,-2)
    }
  }
  const studio={
    paint(f){
      const deployed=f.clip==='Aurora'&&f.t>=2.5
      for(let i=0;i<4;i++)for(const side of ['L','R']){
        byName['Veil'+i+'.'+side].scale.setScalar(deployed?1:0)
        byName['Plume'+i+'.'+side].scale.setScalar(1)
        byName['Plume'+i+'.'+side].rotation.set(0,0,0)
      }
    },
    reset(){}
  }
  const rig={bones,byName}
  const blend=weaponBlend(rig,{},studio)
  const base={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0,dt:1/60,panels:{L:0,R:0},shield:0,guarding:false,cover:'',draw:1}

  // Standby (ready): Wings of Light ON and all 8 DRAGOON pods pointing forward (+Z in body space).
  for(const id of ['wings','burst']){
    blend.paint({...base,id,phase:'ready',clip:id==='wings'?'Aurora':'Corona',t:0},null,false)
    body.updateMatrixWorld(true)
    for(let i=0;i<4;i++)for(const side of ['L','R']){
      assert.ok(byName['Veil'+i+'.'+side].scale.x>0.99,`${id} standby Veil${i}.${side} must be ON`)
      const fwd=new Vector3(0,1,0).transformDirection(byName['Plume'+i+'.'+side].matrixWorld)
      assert.ok(fwd.z>0.99,`${id} standby Plume${i}.${side} must point forward (+Z), got ${fwd.toArray()}`)
    }
  }
  // Firing burst/wings near end of recovery (weight=0.05): Wings of Light & pods remain deployed (no retract!).
  blend.paint({...base,id:'burst',phase:'attack',clip:'Corona',t:2.5},{weapon:4,key:'all',clip:'Corona',contact:2.387,elapsed:0.42,weight:0.05,commit:0},false)
  body.updateMatrixWorld(true)
  for(let i=0;i<4;i++)for(const side of ['L','R']){
    assert.ok(byName['Veil'+i+'.'+side].scale.x>0.99,`burst end-of-shot Veil${i}.${side} must stay ON`)
    const fwd=new Vector3(0,1,0).transformDirection(byName['Plume'+i+'.'+side].matrixWorld)
    assert.ok(fwd.z>0.99,`burst end-of-shot Plume${i}.${side} must stay aimed forward`)
  }
})

test('waist railgun stays strictly straight (0 deg bend) and slides linearly through prime rack & recoil',()=>{
  const bones=[],byName={}
  const add=(name,parent)=>{
    const b=new Bone(); b.name=name; parent?.add(b); bones.push(b); byName[name]=b; return b
  }
  const body=add('ZGMF-X20A',null)
  add('Helmet',body); add('Pelvis',body)
  for(const side of ['L','R']){
    const upper=add('Upper arm.'+side,body),elbow=add('Elbow.'+side,upper),wrist=add('Wrist.'+side,elbow)
    add('Guard.'+side,elbow); add('Set.'+side,wrist); add('Bloom.'+side,wrist)
    const sash=add('Sash.'+side,body)
    add('Offset.'+side,sash)
  }
  const studio={
    paint(){
      for(const side of ['L','R']){
        byName['Offset.'+side].position.set(0,-1.68,0)
        byName['Offset.'+side].rotation.set(.25,-.18,.11)
      }
    },
    reset(){}
  }
  const blend=weaponBlend({bones,byName},{},studio)
  const base={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0,dt:1/60,panels:{L:0,R:0},shield:0,guarding:false,cover:'',draw:1}
  // Prime start (commit = 0): barrel starts retracted at -0.52 and straight (identity quaternion).
  blend.paint({...base,id:'waist',phase:'attack',clip:'Corona',t:1.9,commit:0},{weapon:7,key:'rails',clip:'Corona',contact:2.423,elapsed:-.1,weight:0,commit:0},false)
  assert.ok(byName['Offset.R'].position.y>-0.6&&byName['Offset.R'].position.y<-0.45)
  assert.ok(byName['Offset.R'].quaternion.angleTo(new Quaternion())<1e-6)
  // Prime end (commit = 1): barrel racked cleanly out to -1.68.
  blend.paint({...base,id:'waist',phase:'attack',clip:'Corona',t:2.423,commit:1},{weapon:7,key:'rails',clip:'Corona',contact:2.423,elapsed:-.005,weight:1,commit:1},false)
  assert.ok(Math.abs(byName['Offset.R'].position.y-(-1.68))<1e-5)
  // Discharge kickback (elapsed = 0.035): barrel slams linearly back along +Y (> -1.1), still 0° bend.
  blend.paint({...base,id:'waist',phase:'attack',clip:'Corona',t:2.5,commit:1},{weapon:7,key:'rails',clip:'Corona',contact:2.423,elapsed:.035,weight:1,commit:1},false)
  assert.ok(byName['Offset.R'].position.y>-1.15)
  assert.ok(byName['Offset.R'].quaternion.angleTo(new Quaternion())<1e-6)
})

test('mobilityMode deploys real Blender Veil/Plume bones, Swarm hides destroyed pods, and zero fake primitives exist',()=>{
  const bones=[],byName={}
  const add=(name,parent)=>{
    const b=new Bone()
    b.name=name
    parent?.add(b)
    bones.push(b)
    byName[name]=b
    return b
  }
  const body=add('ZGMF-X20A')
  add('Helmet',body)
  for(const side of ['L','R']){
    const s=side==='L'?1:-1
    const upper=add('Upper arm.'+side,body)
    const elbow=add('Elbow.'+side,upper)
    add('Wrist.'+side,elbow)
    add('Set.'+side,elbow)
    add('Bloom.'+side,elbow)
    for(let i=0;i<4;i++){
      const fan=add('Fan'+i+'.'+side,body)
      add('Plume'+i+'.'+side,fan).position.set(s*2,-i,-2)
      add('Veil'+i+'.'+side,fan).scale.set(0.001,0.001,0.001)
    }
  }
  const studio={
    paint(f){
      for(const b of bones){
        if(b.name.startsWith('Veil'))b.scale.set(f.id==='wings'?1:0.001,f.id==='wings'?1:0.001,f.id==='wings'?1:0.001)
        if(b.name.startsWith('Plume'))b.scale.set(1,1,1)
      }
    },
    reset(){}
  }
  setRigCombatState(null)
  const blend=weaponBlend({bones,byName},{},studio)
  const base={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:1,dt:1/60,panels:{L:0,R:0},shield:0,guarding:false,cover:'',draw:1,pilotId:0}
  // Bank 1 mobilityMode with twin rifles: all 8 real Veil meshes ignite & all 8 real Plume bones detach outward.
  blend.paint({...base,id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0},null,false)
  for(let i=0;i<4;i++)for(const side of ['L','R']){
    assert.ok(byName['Veil'+i+'.'+side].scale.x>0.9,`Veil${i}.${side} must ignite in mobilityMode`)
    assert.ok(Math.abs(byName['Plume'+i+'.'+side].position.x)>2.5,`Plume${i}.${side} must detach in mobilityMode`)
  }
  // Swarm mode: live pod moves real Plume0.L to world coordinates, destroyed pod hides (scale <= 0.001).
  setRigCombatState({
    players:[{id:0,x:0,y:0,z:0},{id:1,x:0,y:0,z:20}],
    dragoonPods:[
      {owner:0,index:0,mode:1,hp:28,target:1,x:6,y:4,z:12},
      {owner:0,index:4,mode:1,hp:0,target:1,x:-6,y:4,z:12}
    ]
  })
  blend.paint({...base,id:'wings',mobilityMode:false,phase:'ready',clip:'Aurora',t:0},null,false)
  assert.ok(Math.abs(byName['Plume0.L'].position.x-6)<1e-3,'Live swarm pod moves real Plume0.L to world pos')
  assert.ok(byName['Plume0.R'].scale.x<=0.001,'Destroyed swarm pod hides real Plume0.R')
  setRigCombatState(null)
  // Anti-regression: zero fake procedural primitive wings/pods/bolts inside armament-optics.mjs.
  const opticsSrc=fs.readFileSync(new URL('./armament-optics.mjs',import.meta.url),'utf8')
  for(const banned of ['createWolGeo','createDragoonGeo','PlaneGeometry','OctahedronGeometry','ConeGeometry','CylinderGeometry']){
    assert.equal(opticsSrc.includes(banned),false,`Fake primitive ${banned} must not exist in armament-optics.mjs`)
  }
})

test('R mode shift plays staged DRAGOON rail-eject, thruster jets, staggered Wings of Light & reverse dock',()=>{
  const bones=[],byName={}
  const add=(name,parent)=>{
    const b=new Bone()
    b.name=name
    parent?.add(b)
    bones.push(b)
    byName[name]=b
    return b
  }
  const body=add('ZGMF-X20A')
  add('Helmet',body)
  for(const side of ['L','R']){
    const s=side==='L'?1:-1
    const upper=add('Upper arm.'+side,body)
    const elbow=add('Elbow.'+side,upper)
    add('Wrist.'+side,elbow)
    add('Set.'+side,elbow)
    add('Bloom.'+side,elbow)
    for(let i=0;i<4;i++){
      const fan=add('Fan'+i+'.'+side,body)
      add('Plume'+i+'.'+side,fan).position.set(s*2,-i,-2)
      add('Veil'+i+'.'+side,fan).scale.set(0.0001,0.0001,0.0001)
    }
  }
  const studio={
    paint(f){
      for(const side of ['L','R'])for(let i=0;i<4;i++){
        const s=side==='L'?1:-1
        byName['Plume'+i+'.'+side].position.set(s*2,-i,-2)
        byName['Plume'+i+'.'+side].rotation.set(0,0,0)
        byName['Plume'+i+'.'+side].scale.set(1,1,1)
        byName['Veil'+i+'.'+side].scale.set(f.id==='wings'?1:0.0001,f.id==='wings'?1:0.0001,f.id==='wings'?1:0.0001)
      }
    },
    reset(){}
  }
  setRigCombatState(null)
  const blend=weaponBlend({bones,byName},{},studio)
  const base={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0,dt:1/60,panels:{L:0,R:0},shield:0,guarding:false,cover:'',draw:1,pilotId:0}
  const stepFrames=(count,overrides={})=>{
    const f={...base,...overrides}
    for(let k=0;k<count;k++){
      f.clock+=f.dt
      blend.paint(f,null,false)
    }
    return f
  }

  // Initial docked frame (Bank 0 Heavy Form).
  const f0=stepFrames(1,{id:'linked',mobilityMode:false,phase:'ready',clip:'Arrival',t:6.06})
  assert.equal(f0.wol.podDeploy,0)
  assert.equal(f0.wol.veilDeploy,0)
  assert.equal(f0.wol.jetPower,0)

  // Press R -> Bank 1 WOL: early (5 frames ≈ 0.083s) pods slide straight along Fan +Y with blazing jets, Veil still tucked!
  const fEarly=stepFrames(5,{id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0})
  assert.ok(fEarly.wol.podDeploy>0.05&&fEarly.wol.podDeploy<0.35,`Early podDeploy should ramp smoothly, got ${fEarly.wol.podDeploy}`)
  assert.equal(fEarly.wol.veilDeploy,0,'Veil must wait for rail clearance before emitting')
  assert.ok(fEarly.wol.jetPower>0.5,`Early eject needs strong thruster jets, got ${fEarly.wol.jetPower}`)
  assert.ok(fEarly.wol.auxPower>0.2,`Early eject needs attitude vernier auxPower, got ${fEarly.wol.auxPower}`)
  assert.ok(byName['Plume0.L'].position.y>0.2,'Plume0.L must slide outward along Fan local +Y')
  for(let i=0;i<4;i++)for(const side of ['L','R']){
    assert.ok(byName['Veil'+i+'.'+side].scale.y<0.05,`Veil${i}.${side} must stay tucked during Phase 1 rail eject`)
  }

  // Mid-eject (9 more frames ≈ 0.233s total): pods further out with jets, Veil staggered ignition begins.
  const fMidEject=stepFrames(9,{id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0})
  assert.ok(fMidEject.wol.jetPower>0.6,`Mid-eject needs blazing jets, got ${fMidEject.wol.jetPower}`)
  assert.ok(byName['Veil0.L'].scale.y>byName['Veil3.R'].scale.y,'Inner left Veil must ignite ahead of outer right Veil')

  // Mid-WOL emission (11 more frames ≈ 0.417s total): Veil growing outward with ignition shock flash.
  const fEmit=stepFrames(11,{id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0})
  assert.ok(byName['Veil0.L'].scale.y>0.25&&byName['Veil0.L'].scale.y<0.98,`Mid-WOL Veil0.L scale.y should be emitting, got ${byName['Veil0.L'].scale.y}`)
  assert.ok(fEmit.wol.shock>0.05,`Mid-WOL ignition must pulse shock, got ${fEmit.wol.shock}`)

  // Settled full WOL (32 more frames ≈ 0.95s total): all 8 pods forward (+Z), all 8 Veil full span, hover idle jets alive.
  const fSettled=stepFrames(32,{id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0})
  body.updateMatrixWorld(true)
  assert.equal(fSettled.wol.podDeploy,1)
  assert.equal(fSettled.wol.veilDeploy,1)
  assert.ok(fSettled.wol.jetPower>=0.2&&fSettled.wol.jetPower<=0.4,`Settled hover idle jet expected, got ${fSettled.wol.jetPower}`)
  for(let i=0;i<4;i++)for(const side of ['L','R']){
    assert.ok(byName['Veil'+i+'.'+side].scale.x>0.95&&byName['Veil'+i+'.'+side].scale.y>0.95,`Veil${i}.${side} must settle full span`)
    const fwd=new Vector3(0,1,0).transformDirection(byName['Plume'+i+'.'+side].matrixWorld)
    assert.ok(fwd.z>0.99,`Settled Plume${i}.${side} must point forward (+Z)`)
  }

  // Press R back to Heavy Form: Veil retracts FIRST (8 frames ≈ 0.133s) while pods stay near halo.
  const fRetractEarly=stepFrames(8,{id:'linked',mobilityMode:false,phase:'ready',clip:'Arrival',t:6.06})
  assert.ok(fRetractEarly.wol.veilDeploy<0.65,`Veil must retract first, got ${fRetractEarly.wol.veilDeploy}`)
  assert.ok(fRetractEarly.wol.podDeploy>0.8,`Pods must wait for Veil retract, got ${fRetractEarly.wol.podDeploy}`)

  // Mid retract (15 more frames ≈ 0.383s total): Veil tucked, pods braking back with thruster jets.
  const fRetractMid=stepFrames(15,{id:'linked',mobilityMode:false,phase:'ready',clip:'Arrival',t:6.06})
  assert.ok(fRetractMid.wol.veilDeploy<0.05,`Veil should be retracted mid-dock, got ${fRetractMid.wol.veilDeploy}`)
  assert.ok(fRetractMid.wol.jetPower>0.4,`Pods must fire braking jets during retract, got ${fRetractMid.wol.jetPower}`)

  // Settled docked (30 more frames ≈ 0.883s total).
  const fDocked=stepFrames(30,{id:'linked',mobilityMode:false,phase:'ready',clip:'Arrival',t:6.06})
  assert.equal(fDocked.wol.podDeploy,0)
  assert.equal(fDocked.wol.veilDeploy,0)
  assert.equal(fDocked.wol.jetPower,0)
  for(let i=0;i<4;i++)for(const side of ['L','R']){
    assert.ok(byName['Veil'+i+'.'+side].scale.y<=0.01,`Docked Veil${i}.${side} must stay hidden`)
  }

  // Mid-transition reversal (R on for 12 frames, then R off immediately): smooth continuous values, zero NaN.
  const prevPods=stepFrames(12,{id:'twin',mobilityMode:true,phase:'ready',clip:'Crosslight',t:0}).wol.podDeploy
  const rev=stepFrames(1,{id:'linked',mobilityMode:false,phase:'ready',clip:'Arrival',t:6.06})
  assert.ok(Number.isFinite(rev.wol.podDeploy)&&Number.isFinite(rev.wol.veilDeploy))
  assert.ok(Math.abs(rev.wol.podDeploy-prevPods)<0.15,'Mid-transition reversal must remain continuous')
})

test('edgeOptics pre-allocates batched WOL jet & flare pool with 0 runtime mesh allocations',()=>{
  const scene=new Scene()
  const cam=new PerspectiveCamera(26,16/9,.1,100)
  cam.position.set(0,5,15)
  cam.updateMatrixWorld(true)
  const edges=edgeOptics(scene)
  let initMeshes=0
  scene.traverse(o=>{if(o.isMesh){initMeshes++;assert.equal(o.layers.mask,1,'All edgeOptics meshes must stay on layer 0')}})
  assert.ok(initMeshes>0&&initMeshes<=2,`Expected batched <= 2 edgeOptics meshes, got ${initMeshes}`)

  const byName={}
  const makeNode=(name,x,y,z)=>{
    const b=new Bone(); b.name=name; b.position.set(x,y,z); b.updateMatrixWorld(true); byName[name]=b; return b
  }
  for(const side of ['.L','.R']){
    makeNode('Bloom'+side,0,1,0)
    for(let i=0;i<4;i++){
      makeNode('Plume'+i+side,side==='.L'?3:-3,i,0)
      makeNode('Veil'+i+side,side==='.L'?2:-2,i,0)
    }
  }
  const pilot={
    byName,
    mesh:{
      userData:{
        cue:{clip:'Rose',time:1.2},
        gear:{wol:{podDeploy:.5,veilDeploy:.5,transition:1,jetPower:1,auxPower:1,shock:.8,veilRoot:1,podJets:new Float32Array(8).fill(1),podVeils:new Float32Array(8).fill(1)}}
      }
    }
  }
  edges.draw(cam,pilot,{guard:0},1.5,.392,false)
  let afterMeshes=0
  scene.traverse(o=>{if(o.isMesh){afterMeshes++;assert.equal(o.layers.mask,1,'No runtime layer-1 meshes allowed')}})
  assert.equal(afterMeshes,initMeshes,'Full Rose + WOL jets/flares must allocate 0 new meshes')
  edges.dispose()
})

test('3P G passive side shields stay symmetric outer-side across w8/w6/w7/w2/w1/w5, steep pitch, banking & w6 fire while preserving w5 0.000m weld',()=>{
  const bones=[],byName={}
  const add=(name,parent,pos=[0,0,0])=>{
    const b=new Bone()
    b.name=name
    b.position.set(pos[0],pos[1],pos[2])
    parent?.add(b)
    bones.push(b)
    byName[name]=b
    return b
  }
  const root=new Bone(); root.name='RigRoot'
  const mesh=new Bone(); mesh.name='RigMesh'; root.add(mesh)
  const unfurl=new Bone(); unfurl.name='Unfurl'; mesh.add(unfurl)
  const body=add('ZGMF-X20A',unfurl,[0,0.01,-0.14])
  add('Helmet',body,[0,1.638,0.246])
  add('Pelvis',body,[0,-0.846,-0.025])
  for(const side of ['L','R']){
    const s=side==='L'?1:-1
    add('Shoulder.'+side,body,[s*1.173,0.222,-0.056])
    const upper=add('Upper arm.'+side,body,[s*1.31,0.047,0.041])
    const elbow=add('Elbow.'+side,upper,[0,-0.882,0])
    const guard=add('Guard.'+side,elbow,[0,-0.073,0.229])
    add('Halo.'+side,guard,[0,-0.281,0.236])
    const wrist=add('Wrist.'+side,elbow,[-s*0.037,-1.034,-0.013])
    add('Set.'+side,wrist,[0,-0.239,0.195])
    add('Bloom.'+side,wrist,[0,-0.1,0])
    for(let i=0;i<4;i++){
      const fan=add('Fan'+i+'.'+side,body,[s*0.4,0.4,-0.3])
      add('Plume'+i+'.'+side,fan,[s*2,-i,-2])
      add('Veil'+i+'.'+side,fan,[0,1,0])
    }
  }
  const studio={
    paint(f){
      body.rotation.set(0,0,0)
      if(f.id==='core')body.rotation.set(0.09,-0.21,0.07,'YXZ')
      else if(f.id==='wings')body.rotation.set(-0.02,0.28,-0.11,'YXZ')
      else if(f.id==='waist')body.rotation.set(-0.07,-0.17,-0.06,'YXZ')
      for(const side of ['L','R']){
        const s=side==='L'?1:-1
        const paired=f.id==='twin'||f.id==='linked'
        byName['Set.'+side].scale.setScalar(paired?1:0.0001)
        byName['Set.'+side].position.set(0,-0.239,0.195)
        byName['Set.'+side].quaternion.identity()
        byName['Upper arm.'+side].rotation.set(0,0,0)
        byName['Elbow.'+side].rotation.set(0,0,0)
        byName['Wrist.'+side].rotation.set(0,0,0)
        byName['Guard.'+side].position.set(0,-0.073,0.229)
        byName['Guard.'+side].quaternion.identity()
        byName['Halo.'+side].position.set(0,-0.281,0.236)
        byName['Halo.'+side].quaternion.identity()
        if(f.id==='twin'&&side==='R'){
          // Reproduce Crosslight@rifleR wide forward-sideways right forearm (~54 deg lateral, +Z forward)
          byName['Upper arm.R'].rotation.set(-1.05,-0.55,-0.45,'YXZ')
          byName['Elbow.R'].rotation.set(-0.35,0.2,0.1,'YXZ')
        }else if(f.id==='linked'){
          byName['Upper arm.'+side].rotation.set(-0.45,s*0.2,s*0.25,'YXZ')
          byName['Elbow.'+side].rotation.set(-0.7,0,0,'YXZ')
        }else if(f.id==='blades'&&side==='R'){
          byName['Upper arm.R'].rotation.set(-0.95,-0.5,-0.4,'YXZ')
          byName['Elbow.R'].rotation.set(-0.4,0.15,0.1,'YXZ')
        }
        for(let i=0;i<4;i++){
          byName['Veil'+i+'.'+side].scale.setScalar(f.id==='wings'?1:0.0001)
          byName['Plume'+i+'.'+side].scale.setScalar(1)
        }
      }
    },
    reset(){}
  }
  const blend=weaponBlend({bones,byName},{},studio)
  const base={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0.5,dt:1/60,panels:{L:0,R:0},passive:{L:1,R:1},shield:0,guarding:false,cover:'',draw:1,pilotId:0}

  // Capture ground-truth w5 Set.L -> Set.R dock transform with passive OFF
  mesh.rotation.set(0,0,0)
  blend.paint({...base,id:'linked',phase:'ready',clip:'Arrival',t:6.06,passive:{L:0,R:0}},null,false)
  root.updateMatrixWorld(true)
  const dockRef=byName['Set.L'].matrixWorld.clone().invert().multiply(byName['Set.R'].matrixWorld)
  const dockPos=new Vector3().setFromMatrixPosition(dockRef)
  const dockQ=new Quaternion().setFromRotationMatrix(dockRef)

  const settlePaint=(frame,act=null)=>{
    blend.paint({...frame,dt:0.3},act,false)
    blend.paint({...frame,dt:1/60},act,false)
  }
  const poses=[
    {label:'level',rx:0,rz:0},
    {label:'dive-75+bankR',rx:0.82,rz:0.55},
    {label:'climb+75+bankL',rx:-0.52,rz:-0.45}
  ]
  for(const {label,rx,rz} of poses){
    mesh.rotation.set(rx,0,rz,'YXZ')
    // Free-hand weapons (w8 core, w6 wings ready + firing Sigma gesture, w7 waist)
    for(const [id,clip,act] of [
      ['core','Crosslight',null],
      ['wings','Aurora',null],
      ['wings','Aurora',{weapon:6,key:'drones',clip:'Aurora',contact:2.5,elapsed:0.06,weight:1,commit:1}],
      ['waist','Corona',null]
    ]){
      settlePaint({...base,id,phase:act?'attack':'ready',clip,t:act?2.56:0},act)
      root.updateMatrixWorld(true)
      const rootInv=root.matrixWorld.clone().invert()
      for(const side of ['L','R']){
        const sign=side==='L'?1:-1
        const halo=byName['Halo.'+side]
        assert.ok(halo.quaternion.angleTo(new Quaternion())<1e-6,`${id} ${label} Halo.${side} must stay flush on Guard`)
        assert.ok(halo.position.distanceTo(new Vector3(0,-0.281,0.236))<1e-5,`${id} ${label} Halo.${side} must stay seated on gem`)
        const nR=new Vector3(0,0,1).transformDirection(rootInv.clone().multiply(halo.matrixWorld)).normalize()
        assert.ok(sign*nR.x>=0.85,`${id} ${label} ${act?'fire':'ready'} Halo.${side} must face outer side (>=0.85), got ${nR.toArray().map(v=>v.toFixed(2))}`)
        assert.ok(-nR.z<=0.25,`${id} ${label} ${act?'fire':'ready'} Halo.${side} must never face flat rear (-z<=0.25), got ${nR.toArray().map(v=>v.toFixed(2))}`)
        assert.ok(nR.y>=-0.05,`${id} ${label} ${act?'fire':'ready'} Halo.${side} must not tilt under, got ${nR.toArray().map(v=>v.toFixed(2))}`)
      }
    }

    // Armed weapons: w2 twin rifles & w1 dual blades
    for(const [id,clip] of [['twin','Crosslight'],['blades','Rose']]){
      settlePaint({...base,id,phase:'ready',clip,t:0})
      root.updateMatrixWorld(true)
      const rootInv=root.matrixWorld.clone().invert()
      for(const side of ['L','R']){
        const sign=side==='L'?1:-1
        const nR=new Vector3(0,0,1).transformDirection(rootInv.clone().multiply(byName['Halo.'+side].matrixWorld)).normalize()
        assert.ok(sign*nR.x>=0.80,`${id} ${label} Halo.${side} must face outer side (>=0.80), got ${nR.toArray().map(v=>v.toFixed(2))}`)
        assert.ok(-nR.z<=0.35,`${id} ${label} Halo.${side} must never face flat rear (-z<=0.35), got ${nR.toArray().map(v=>v.toFixed(2))}`)
      }
    }

    // w5 Linked Rifle: 0.000m Set.L <-> Set.R weld preserved + both G shields face outer side
    settlePaint({...base,id:'linked',phase:'ready',clip:'Arrival',t:6.06})
    root.updateMatrixWorld(true)
    const curDock=byName['Set.L'].matrixWorld.clone().invert().multiply(byName['Set.R'].matrixWorld)
    const posDrift=new Vector3().setFromMatrixPosition(curDock).distanceTo(dockPos)
    const angDrift=new Quaternion().setFromRotationMatrix(curDock).angleTo(dockQ)
    assert.ok(posDrift<1e-4,`w5 ${label} Set.R drifted ${posDrift}m from Set.L`)
    assert.ok(angDrift<1e-4,`w5 ${label} Set.R rotated ${angDrift} rad off Set.L`)
    const rootInv=root.matrixWorld.clone().invert()
    for(const side of ['L','R']){
      const sign=side==='L'?1:-1
      const nR=new Vector3(0,0,1).transformDirection(rootInv.clone().multiply(byName['Halo.'+side].matrixWorld)).normalize()
      assert.ok(sign*nR.x>=0.80,`w5 ${label} Halo.${side} must face outer side (>=0.80), got ${nR.toArray().map(v=>v.toFixed(2))}`)
    }
  }
})
