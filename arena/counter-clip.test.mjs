import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bone,Quaternion,Vector3 } from 'three'
import { gestures,contactTime } from './gesture.mjs'
import { sortiePose } from './sortie-pose.mjs'

// Marker channels give each action its own X value and expose its clock on Y.
// No model or graphics driver required. A shifted elbow remains detectable
// even if the numerical muzzle point is correct.
const arm=['Shoulder','Upper arm','Elbow','Wrist','Set','Slide','Muzzle','Blade','Saber']
const other=['Guard','Thigh','Knee','Ankle']
const sides=['L','R']
const tags={Float:1,Crosslight:2,Aegis:3,Arrival:4,Rose:5,Unfurl:6}
function rigFor(body,hz=60) {
  const drivers=[body,'Helmet','Pelvis','Backpack',...sides.flatMap(side=>[...arm,...other].map(tag=>tag+'.'+side))]
  const bones=drivers.map(name=>Object.assign(new Bone(),{name}))
  const byName=Object.fromEntries(bones.map(b=>[b.name,b]))
  const mesh={userData:{}}
  const rest=bones.map(b=>({p:b.position.clone(),q:b.quaternion.clone(),s:b.scale.clone()}))
  const pose=i=>{
    const b=bones[i],r=rest[i]
    b.position.copy(r.p);b.quaternion.copy(r.q);b.scale.copy(r.s)
  }
  const motion={},axis=new Vector3(1,0,0)
  for(const [clip,tag] of Object.entries(tags)){
    motion[clip]={duration:8,channels:bones.flatMap((b,i)=>{
      const rows=[{i,k:0,prop:'position',keys:[0,8].map(t=>({t,value:new Vector3(tag,t,i)}))}]
      if(b.name.startsWith('Upper arm.')){
        const value=new Quaternion().setFromAxisAngle(axis,.1*tag)
        rows.push({i,k:1,prop:'quaternion',keys:[0,8].map(t=>({t,value}))})
      }
      if(b.name.startsWith('Blade.')){
        const value=new Vector3().setScalar(clip==='Rose'?1:.0001)
        rows.push({i,k:2,prop:'scale',keys:[0,8].map(t=>({t,value}))})
      }
      return rows
    })}
  }
  const track=sortiePose({mesh,bones,byName,pose},{poses:{rest},motion})
  const p={id:0,weapon:2,guard:0,shield:0,stow:false,pitch:0}
  let clock=0
  function tick(events=[],dt=1/hz){
    for(const e of events)track.event({id:0,...e},p,[p],false)
    track.animate(p,dt,clock,false,0,0,0,0,0,false)
    track.tick(p,dt)
    clock+=dt
    return mesh.userData
  }
  function at(name,clip,time){
    const value=byName[name].position
    assert.ok(Math.abs(value.x-tags[clip])<1e-5,name+' expected '+clip+' got '+value.x)
    if(time!==undefined)assert.ok(Math.abs(value.y-time)<1e-5,name+' expected '+time+' got '+value.y)
    assert.equal(value.z,drivers.indexOf(name))
    if(name.startsWith('Upper arm.')){
      const target=new Quaternion().setFromAxisAngle(axis,.1*tags[clip])
      assert.ok(byName[name].quaternion.angleTo(target)<1e-5,name+' unexpected extra rotation')
    }
    if(name.startsWith('Blade.'))assert.equal(byName[name].scale.x,clip==='Rose'?1:.0001)
  }
  const settle=()=>{for(let i=0;i<hz*.42;i++)tick()}
  return {tick,settle,at,p,byName}
}

test('authored offhand uses its own rifle window while Studio keeps its native single-hand driver',()=>{
  for(const native of [true,false])for(const [weapon,hand] of [[2,1],[2,2],[9,1],[10,2],[10,undefined]]){
    const p={id:0,weapon},g=gestures(native)
    g.event({id:0,type:'shot',weapon,hand},p,[p],false)
    const act=g.sample(p).act
    const left=weapon===2&&hand===2||!native&&weapon===10
    assert.equal(act.weapon,weapon)
    assert.equal(act.key,left?'rifleL':'rifleR')
    assert.equal(act.time,contactTime(act.key))
    assert.equal(act.elapsed,0)
  }
})

for(const body of ['Kite','Breaker'])for(const guard of [1,2]){
  const firing=guard===1?'R':'L',cover=guard===1?'L':'R'
  const weapon=guard+8
  const point=contactTime('rifle'+firing)
  test(body+' '+firing+' direct fire samples the corresponding release',()=>{
    const {p,tick,at}=rigFor(body)
    p.weapon=weapon
    tick([{type:'shot',weapon}])
    for(const key of arm)at(key+'.'+firing,'Crosslight',point)
  })
  test(body+' '+firing+' counters preserve guard and own only the firing arm',()=>{
    for(const hz of [30,60,120])for(const prior of [0,1,2,3]){
      const {p,tick,settle,at,byName}=rigFor(body,hz)
      p.guard=prior
      settle()
      p.guard=guard
      p.weapon=weapon
      const {cue,gear}=tick([{type:'guard',guard},{type:'shot',weapon}])
      assert.equal(cue.time,point)
      assert.equal(gear.cover,cover)
      assert.equal(gear.panels[firing],0)
      for(const key of arm){
        at(key+'.'+firing,'Crosslight',point)
        at(key+'.'+cover,'Aegis')
      }
      for(const name of [body,'Helmet','Pelvis','Backpack',...other.map(k=>k+'.'+firing)])at(name,'Aegis')
      const later=tick().cue
      assert.ok(later.time>point)
      at('Elbow.'+firing,'Crosslight',later.time)
      let x=tags.Crosslight
      for(let step=0;step<hz*.33;step++){
        const {cue}=tick()
        const now=byName['Elbow.'+firing].position.x
        const expected=tags.Aegis-(cue?.weight??0)
        assert.ok(Math.abs(now-expected)<1e-5&&now>=x-1e-5,'discontinuous return to guard')
        x=now
      }
      at('Elbow.'+firing,'Aegis')
      at('Elbow.'+cover,'Aegis')
    }
  })
  test(body+' '+firing+' cannot shoot through its own cover',()=>{
    for(const current of [3,3-guard,guard]){
      const {p,tick,at,settle}=rigFor(body)
      p.guard=current
      p.weapon=weapon
      settle()
      p.stow=current===guard
      const {gear}=tick([{type:'shot',weapon}])
      assert.equal(gear.counter,undefined)
      at('Elbow.L','Aegis')
      at('Elbow.R','Aegis')
    }
  })
  test(body+' '+firing+' releases during guard entry despite a prior hit',()=>{
    const {p,tick,at,settle}=rigFor(body)
    settle()
    p.weapon=weapon
    p.guard=guard
    p.pitch=.28
    tick([{type:'guard',guard},{type:'hit',target:0,amount:29,weapon:2}])
    tick([{type:'shot',weapon}],0)
    at('Upper arm.'+firing,'Crosslight',point)
    at('Upper arm.'+cover,'Aegis')
    at('Slide.'+firing,'Crosslight',point)
  })
}
