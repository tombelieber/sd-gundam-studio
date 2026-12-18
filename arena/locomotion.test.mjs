import test from 'node:test'
import assert from 'node:assert/strict'
import { Bone, Group, Line3, Quaternion, Vector3 } from 'three'
import { locomotion } from './locomotion.mjs'
import { pack } from './locomotion-pack.mjs'
import { groundAt } from './map.mjs'
import { soleHeight } from './locomotion-feet.mjs'

// Minimal rigid chain with the same units and hierarchy as the pilot. No
// geometry, scene downloads or renderer are required for movement checks.
function fixture(hz=60) {
  const root=new Group(),mesh=new Group(),bones=[],byName={}
  root.add(mesh)
  mesh.scale.setScalar(.392)
  mesh.position.y=1.88
  function bone(name,parent,x=0,y=0,z=0) {
    const b=new Bone()
    b.name=name
    b.position.set(x,y,z)
    parent.add(b)
    bones.push(b)
    byName[name]=b
    return b
  }
  const torso=bone('ZGMF-X20A',mesh)
  bone('Helmet',torso,0,1.57,0)
  const hips=bone('Pelvis',torso,0,-.846,-.025)
  for(const sign of [1,-1]){
    const link=(name,...params)=>bone(name+(sign>0?'.L':'.R'),...params)
    const thigh=link('Thigh',hips,sign*.542,-.349,-.095)
    const knee=link('Knee',thigh,0,-.903)
    link('Ankle',knee,0,-1.224,.021)
    const arm=link('Upper arm',torso,sign,1)
    const elbow=link('Elbow',arm,0,-1)
    const wrist=link('Wrist',elbow,0,-1)
    link('Set',wrist)
    const dorsal=link('Dorsal',torso,.8*sign,.7,-1)
    for(let j=0;j<2;j++){
      const leaf=link('Leaf'+j,dorsal)
      for(let k=2*j;k<2*j+2;k++){
        const fan=link('Fan'+k,leaf,sign*.07,.4)
        link('Plume'+k,fan,0,1.326)
      }
    }
  }
  const rig={byName,root,mesh,bones}
  const rest=bones.map(b=>({p:b.position.clone(),q:b.quaternion.clone()}))
  const fly=bones.map(b=>({q:b.quaternion.clone()}))
  fly[bones.indexOf(byName['Knee.R'])].q.setFromAxisAngle(new Vector3(1,0,0),1)
  fly[bones.indexOf(byName['Knee.L'])].q.setFromAxisAngle(new Vector3(1,0,0),.48)
  const motion=locomotion(rig,{poses:{rest,fly}})
  const p={id:0,x:0,y:0,z:27,vx:0,vy:0,vz:0,yaw:0,pitch:0}
  mesh.userData.gear={id:'twin',phase:'ready',commit:0,draw:1}
  const state={damageChunks:[]}
  const dt=1/hz
  let t=0
  function frame(input={},count=1) {
    Object.assign(p,input)
    for(let j=0;j<count;j++){
      t+=dt
      p.x+=p.vx*dt;p.z+=p.vz*dt
      // Each render starts from the sampled Studio pose.
      for(const b of bones)b.quaternion.identity()
      motion.update(p,state,dt,t,{hero:true})
      root.updateMatrixWorld(true)
    }
  }
  return {rig,p,rest,frame,motion}
}

function sole(ankle) {
  const q=ankle.getWorldQuaternion(new Quaternion())
  const pitch=-Math.asin(new Vector3(0,0,1).applyQuaternion(q).y)
  const h=ankle.getWorldPosition(new Vector3()).y
  const pad=new Vector3(0,-.4474,-.448).applyMatrix4(ankle.matrixWorld)
  const toe=new Vector3(0,-.445,1.128).applyMatrix4(ankle.matrixWorld)
  return {height:h-.392*soleHeight(pitch),toe,pad}
}

test('two pads bear on the deck and turn out slightly without an idle bounce',()=>{
  const {frame,rig:{byName:n,mesh}}=fixture()
  frame()
  const initial=mesh.position.y
  frame({},75)
  assert.equal(mesh.position.y,initial)
  for(const hand of ['L','R']){
    const ankle=n['Ankle.'+hand]
    const toe=new Vector3(0,0,1).transformDirection(ankle.matrixWorld)
    assert.ok(Math.abs(sole(ankle).height)<.0001)
    assert.ok(toe.z<-.9&&Math.sign(toe.x)===(hand==='L'?-1:1))
  }
})

test('boots plant without sliding across rates and directions', () => {
  for (const hz of [30, 60, 120]) for (const [dir, vx, vz] of [['slowFwd', 0, -.84], ['strafeL', -2.1, 0], ['back', 0, 2.1]]) {
    const {frame, rig: {byName: n}} = fixture(hz)
    const boots = ['Ankle.L', 'Ankle.R'].map(k => ({k, max: 0, ground: 0, pins: 0, prev: null}))
    frame({}, 6)
    frame({vx, vz}, Math.ceil(hz * .25))
    for (let i=0;i<2*hz;i++) {
      frame()
      for (const b of boots) {
        const s = sole(n[b.k]), g = Math.abs(s.height) < .001
        if (s.height > b.max) b.max = s.height
        if (g) b.ground++
        if (g && b.prev && (b.prev.pad.distanceTo(s.pad) < .004 || b.prev.toe.distanceTo(s.toe) < .004)) b.pins++
        b.prev = g ? s : null
      }
    }
    frame({vx: 0, vz: 0}, Math.ceil(hz * .65))
    for (const b of boots) {
      const tag = `${hz}Hz ${dir} ${b.k}`
      assert(b.max > .032, `${tag} lift ${b.max}`)
      assert(b.ground > hz * .65, `${tag} ground ${b.ground / hz}s`)
      assert(b.pins > hz * .45, `${tag} stationary ${b.pins}`)
      assert(Math.abs(sole(n[b.k]).height) < .002, `${tag} release`)
    }
  }
})

test('strafe reversals leave room between the boots without a thigh snap', () => {
  const {frame, rig: {byName: n}} = fixture()
  frame({yaw: .4}, 7)
  const commands = [[6,1,.4,26], [-6,1,-.58,24], [3,.5,.42,31], [0,0,-.58,15]]
  const thighs = [n['Thigh.L'], n['Thigh.R']]
  const prev = thighs.map(b => b.quaternion.clone())
  const axis = ({pad, toe}) => new Line3(pad.setY(0), toe.setY(0))
  const gap = (p, line) => p.distanceTo(line.closestPointToPoint(p, true, new Vector3()))
  for (const [vx,vz,yaw,ticks] of commands) {
    for (let i=0;i<ticks;i++) {
      frame({vx,vz,yaw})
      const l = axis(sole(n['Ankle.L'])), r = axis(sole(n['Ankle.R']))
      const clearance = Math.min(gap(l.start,r), gap(l.end,r), gap(r.start,l), gap(r.end,l))
      assert.ok(clearance > .24, `heel-to-toe separation ${clearance}`)
      for (const [j,b] of thighs.entries()) {
        const turn = prev[j].angleTo(b.quaternion)
        assert.ok(turn < .5, `thigh turn ${turn}`)
        prev[j].copy(b.quaternion)
      }
    }
  }
})

test('boots keep contact on the cross slope going uphill and downhill', () => {
  const {frame,p,rig:{byName:n}} = fixture()
  Object.assign(p,{x:-190.5,z:255,y:groundAt(-190.5,255)})
  frame({},6)
  for(const vx of [.84,-.84]) {
    let planted=0
    for(let i=0;i<120;i++) {
      frame({vx,y:groundAt(p.x+vx/60,p.z)})
      let low=Infinity
      for(const side of ['L','R']) {
        const {toe,pad}=sole(n['Ankle.'+side])
        low=Math.min(low,toe.y-groundAt(toe.x,toe.z),pad.y-groundAt(pad.x,pad.z))
      }
      assert.ok(low>-.006,`shoe crossed terrain by ${-low}`)
      if(low<.01)planted++
    }
    assert.ok(planted>80,`only ${planted} supported frames`)
  }
})

test('ground travel alternates planted heel and toe support through full strides',()=>{
  const {frame,rig:{byName:n}}=fixture()
  frame({},8)
  frame({vz:-10.5},25)
  const lifted={L:false,R:false},planted={L:0,R:0},previous={}
  for(let i=0;i<50;i++){
    frame()
    for(const side of ['L','R']){
      const contact=sole(n['Ankle.'+side])
      assert.ok(contact.height>=-.0002)
      if(contact.height>.12)lifted[side]=true
      const last=previous[side]
      if(last&&last.height<.0001&&contact.height<.0001){
        const dz=Math.min(contact.toe.distanceTo(last.toe),contact.pad.distanceTo(last.pad))
        assert.ok(dz<.008,'supporting point moved across the deck')
        planted[side]++
      }
      previous[side]=contact
    }
  }
  assert.ok(lifted.L&&lifted.R)
  assert.ok(planted.L>=4&&planted.R>=4)
})

test('dash folds the torso while the helmet leads and the trailing knees differ',()=>{
  const final=[]
  for(const hz of [30,60,120]){
    const {frame,rig:{byName:n,mesh},motion}=fixture(hz)
    frame({y:38},hz/3)
    frame({dashing:true,vz:-60},hz/3)
    assert.ok(mesh.rotation.x>1)
    const look=new Vector3(0,0,1).transformDirection(n.Helmet.matrixWorld)
    assert.ok(Math.abs(look.y)<.18)
    assert.ok(n['Knee.R'].quaternion.angleTo(n['Knee.L'].quaternion)>.36)
    frame({},hz/2)
    final.push(mesh.rotation.x)
    frame({dashing:false,vz:0},hz)
    assert.ok(Math.abs(mesh.rotation.x)<.11)
    motion.reset()
    assert.equal(mesh.position.y,1.88)
    assert.equal(mesh.quaternion.w,1)
  }
  assert.ok(Math.max(...final)-Math.min(...final)<.01)
})

test('fan articulation carries docked plumes and preserves an active remote emitter',()=>{
  const {rig,rest}=fixture()
  const wings=pack(rig,rest)
  const {byName:n,root}=rig
  const remote=n['Plume3.L'],docked=n['Plume1.R']
  root.position.set(20,33,-9)
  root.rotation.y=.82
  remote.position.set(3,4,-2)
  remote.rotation.set(.48,1.15,.66)
  root.updateMatrixWorld(true)
  const origin=remote.matrixWorld.clone(),seat=docked.matrixWorld.clone()
  wings({release:1,drive:1,bank:.26,air:.77,open:.6,run:0,brake:0,liftOff:0,height:33,swing:0},{})
  root.updateMatrixWorld(true)
  assert.ok(origin.elements.every((x,i)=>Math.abs(x-remote.matrixWorld.elements[i])<1e-6))
  assert.ok(seat.elements.some((x,i)=>Math.abs(x-docked.matrixWorld.elements[i])>.1))
})


test('a lateral dash clears the deck and braking settles on both boots',()=>{
  const {frame,rig:{byName:n}}=fixture()
  frame()
  for(let i=0;i<60;i++){
    frame({vx:i<18?-28:Math.min(0,-28+(i-17)*2.4),dashing:i<18})
    for(const side of ['L','R']){
      const {pad,toe}=sole(n['Ankle.'+side])
      assert.ok(Math.min(pad.y,toe.y)>-.001,'a boot crossed the deck')
    }
  }
  for(const side of ['L','R'])assert.ok(Math.abs(sole(n['Ankle.'+side]).height)<.0001)
})

test('the contact frame leaves the sampled carrier and recoil joints alone',()=>{
  const {frame,rig:{byName:n,mesh}}=fixture()
  frame({y:25,vx:11,vz:-38,dashing:true},24)
  mesh.userData.cue={clip:'Corona'}
  mesh.userData.gear={id:'burst',phase:'attack',commit:1}
  frame()
  for(const name of ['Pelvis','Upper arm.L','Elbow.R','Wrist.L','Set.R']){
    assert.ok(n[name].quaternion.angleTo(new Quaternion())<1e-6)
  }
})
