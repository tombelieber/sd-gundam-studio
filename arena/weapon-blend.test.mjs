import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone, Quaternion, Vector3 } from 'three'
import { capture } from './articulation.mjs'
import { arsenal } from './arsenal.mjs'
import { gestures, contactTime } from './gesture.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { weaponBlend } from './weapon-blend.mjs'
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
  assert.equal(g.sample(p).act.commit,0)
  g.tick(p,.1)
  assert.equal(g.sample(p).act.commit,.5)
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
  for(const [weapon,type,key] of [[6,'missile','drones'],[3,'missile','salvo'],[4,'burst','all'],[7,'shot','rails'],[8,'shot','beam']]){
    const p={id:0,weapon},g=gestures(true)
    const base=contactTime(key)
    g.event({id:0,type,weapon},p,[p],false)
    for(let i=0;i<60;i++){
      const act=g.sample(p).act
      if(!act)break
      assert.ok(act.time>=base-1e-6&&act.time<=base+0.3,`${key} drifted to ${act.time} (contact=${base})`)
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
