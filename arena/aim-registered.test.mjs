import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { aimRegistered } from './aim-registered.mjs'
import { worldAim } from './aim-swing.mjs'
import { viewAim } from './aim-view.mjs'

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const Y=v(0,1,0)
const relative=(a,b)=>new Matrix4().copy(a.matrixWorld).invert().multiply(b.matrixWorld)

test('the pivot solver chooses the smaller offset swing, including the rear intersection',()=>{
  const solve=worldAim(),q=new Quaternion()
  const pivot=v(12,-3,-4),axis=v(0,0,1),tip=pivot.clone().add(v(1,0,-3))
  // A point already on the forward ray must not jump to the far side of the sphere.
  assert.ok(solve(q,pivot,tip,axis,tip.clone().add(axis)))
  assert.ok(q.angleTo(new Quaternion())<1e-6)
  for(let i=0;i<64;i++){
    const target=pivot.clone().add(v(Math.sin(i)*7,Math.cos(i*.73)*21,6+Math.cos(i)))
    assert.ok(solve(q,pivot,tip,axis,target))
    const origin=tip.clone().sub(pivot).applyQuaternion(q).add(pivot)
    assert.ok(axis.clone().applyQuaternion(q).angleTo(target.sub(origin))<1e-6)
  }
  for(const target of [pivot,pivot.clone().add(v(.01)),v(Infinity,0,0)]){
    assert.equal(solve(q,pivot,tip,axis,target),false)
    assert.deepEqual(q.toArray(),[0,0,0,1])
  }
})

function fixture(id,weapon){
  const root=new Object3D(),byName={},anchors={}
  const bone=(name,parent,x=0,y=0,z=0)=>{
    const b=byName[name]=new Object3D()
    b.position.set(x,y,z)
    parent.add(b)
    return b
  }
  root.scale.setScalar(.392)
  root.rotation.set(.18,1.98,-.28)
  const mesh=bone('mesh',root)
  const body=bone('ZGMF-X20A',mesh)
  bone('Pelvis',body,0,-.8)
  for(const side of ['R','L']){
    const sign=side==='R'?-1:1
    const arm=bone('Upper arm.'+side,body,1.31*sign)
    const elbow=bone('Elbow.'+side,arm,0,-.88)
    const wrist=bone('Wrist.'+side,elbow,0,-1.05)
    const grip=bone('Set.'+side,wrist,0,-.24,.195)
    grip.rotation.set(1.48,.94*sign,.18)
    const slide=bone('Slide.'+side,grip,0,2.58,-.45)
    anchors['gun'+side]=bone('muzzle.'+side,slide,0,.76,.033)
  }
  mesh.userData.gear={id,draw:1,panels:{L:0,R:0},phase:'attack'}
  mesh.userData.cue={weapon,key:'rifleR',elapsed:0,weight:1}
  root.updateMatrixWorld(true)
  const pilot={root,mesh,byName,anchors}
  const me={hp:100,id:0,x:0,y:0,z:0,target:1,yaw:0,pitch:0}
  const shield=v(1.3,3.7,-11)
  const fleet={pilot:i=>i===0?pilot:null,anchor:()=>shield}
  const target={hp:100,id:1,x:1,y:2,z:-12,guard:1,yaw:0}
  const state={players:[me,target]}
  const aim=aimRegistered(fleet)
  function shoot(blocked=false){
    const shot={type:'shot',weapon,id:0,target:1,x:1,y:3.6,z:-12}
    const hit={type:'hit',weapon,id:0,target:1,blocked}
    aim(me,state,[shot,hit],1/60,false)
    const mark=v().copy(shot),center=v(0,1.6)
    return blocked?shield:mark.lerp(center,.96/mark.distanceTo(center))
  }
  return {shoot,mesh,byName,anchors}
}

function aligned(nozzle,target){
  const axis=Y.clone().transformDirection(nozzle.matrixWorld)
  const actual=target.clone().sub(nozzle.getWorldPosition(v()))
  assert.ok(axis.angleTo(actual)<1e-6)
}

test('counter fire follows the actual shield while the guarded side and gameplay hit stay fixed',()=>{
  const {shoot,mesh,byName:n,anchors}=fixture('right',9)
  mesh.userData.gear.panels.L=1
  mesh.visible=false
  const panel=n['Wrist.L'].matrixWorld.clone()
  aligned(anchors.gunR,shoot(true))
  assert.deepEqual(n['Wrist.L'].matrixWorld,panel)
})

test('linked halves follow the left wrist as a single assembly even through recoil',()=>{
  const {shoot,mesh,byName:n,anchors}=fixture('linked',5)
  mesh.userData.cue.elapsed=.063
  const front=n['Set.R'],rear=n['Set.L'],palm=n['Wrist.L']
  const held=relative(palm,rear)
  const locked=relative(rear,front)
  aligned(anchors.gunR,shoot())
  for(const [before,after] of [[held,relative(palm,rear)],[locked,relative(rear,front)]]){
    assert.ok(before.elements.every((x,i)=>Math.abs(x-after.elements[i])<1e-10))
  }
})

test('the cockpit bore and linked receiver follow a rotated camera without moving the grip',()=>{
  const {mesh,byName,anchors}=fixture('linked',5)
  const camera=new PerspectiveCamera(64,1.6,.14,3500)
  camera.position.set(-37,11,86)
  camera.rotation.set(.19,.84,-.1)
  camera.updateMatrixWorld(true)
  const target=v(.61,1.7,-11).applyMatrix4(camera.matrixWorld)
  const view=new Object3D(),aim=viewAim()
  const front=3.406-.028
  const seat=v(-.49,-.44,-1.13)
  const rotations=[]
  for(const side of ['R','L']){
    view.position.copy(seat)
    view.scale.setScalar(.284)
    view.rotation.set(.11,-.12,.07,'YXZ')
    view.rotateY(Math.PI)
    view.rotateX(Math.PI/2)
    aim(view,{mesh,byName,anchors},camera,[target],side,false,front)
    assert.deepEqual(view.position,seat)
    rotations.push(view.quaternion.clone())
    view.updateMatrix()
    const muzzle=camera.matrixWorld.clone().multiply(view.matrix)
      .multiply(new Matrix4().makeTranslation(0,front,0))
      .multiply(relative(byName['Set.R'],anchors.gunR))
    const axis=Y.clone().transformDirection(muzzle)
    assert.ok(axis.angleTo(target.clone().sub(v().setFromMatrixPosition(muzzle)))<1e-6)
  }
  assert.ok(rotations[0].angleTo(rotations[1])<1e-6)
})
