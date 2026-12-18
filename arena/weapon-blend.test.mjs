import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone, Quaternion } from 'three'
import { capture } from './articulation.mjs'
import { arsenal } from './arsenal.mjs'
import { gestures, contactTime } from './gesture.mjs'
import { sortiePose } from './sortie-pose.mjs'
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
