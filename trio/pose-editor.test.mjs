import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Group,Quaternion,Vector3} from 'three'
import {poseCatalog} from './pose-catalog.js'
import {poseEditor,poseSelection} from './pose-editor.js'
import {poseRig} from './pose-rig.js'
import {rig} from './rig.js'

const tr=en=>en
const names=groups=>groups.flatMap(group=>group.rows.flatMap(row=>[row.name,row.right].filter(Boolean)))
const selected=groups=>groups.flatMap(group=>group.rows.flatMap(row=>[row.L,row.R].filter(Boolean)))
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)

function fixture(unit){
 const model=new Group()
 for(const name of names(poseCatalog(unit))){
  const node=new Group()
  node.name=name
  model.add(node)
 }
 const r=rig(model)
 const o={edits:new Map(),explode:0}
 const ctx={app:{r},o,unit,tr}
 return {r,o,ctx,n:r.n}
}

for(const [unit,count,digits] of [['destiny',85,26],['infinite-justice',74,30],['legend',81,30]]){
 test(unit+' exposes each physical pivot exactly once and excludes socket markers',()=>{
  const list=names(poseCatalog(unit))
  assert.equal(list.length,count)
  assert.equal(new Set(list).size,count)
  assert.equal(list.filter(key=>/^(Finger|Thumb|Knuckle|Tip\d[LR])/.test(key)).length,digits)
  assert.ok(!list.some(key=>/^(Sole|Jet|WingEnd|RifleTip|Grip|Clamp|Tail|Vernier|Tip\d$)/.test(key)))
  const {ctx}=fixture(unit)
  assert.deepEqual(selected(poseSelection(ctx)),list)
 })
}

test('kit uses the visible solids, including both jaws on one shield and the two spike mounts',()=>{
 const {ctx,o}=fixture('infinite-justice')
 Object.assign(o,{plates:'NL',armOnly:true,side:'L'})
 ctx.app.parts={list:()=>[{joint:'JawR'},{joint:'JawL'},{joint:'Shield'}]}
 assert.deepEqual(selected(poseSelection(ctx)),['Shield','JawL','JawR'])
 const {ctx:pack}=fixture('legend')
 Object.assign(pack.o,{plates:'JO',kitJoints:['Pod0','Pod1']})
 pack.app.parts={list:(...args)=>args[4].map(joint=>({joint}))}
 assert.deepEqual(selected(poseSelection(pack)),['Pod0','Pod1'])
})

test('independent rotations, grouped travel and per-part reset preserve other controls',()=>{
 const {ctx,r,o,n}=fixture('destiny')
 const edit=poseRig(ctx)
 edit.rotate('Head',2,.12)
 edit.rotate('ArmR',1,.42)
 edit.rotate('Unknown',1,.25)
 edit.rotate('Shield',0,NaN)
 edit.deploy('ShieldTop',.5)
 edit.deploy('Shield',1)
 edit.deploy('WingR',1)
 o.explode=.43
 assert.equal(edit.active(),true)
 assert.equal(o.edits.size,2)
 edit.apply(r)
 near(n.ShieldTop.position.y,.17)
 near(n.ShieldBottom.position.y,-.34)
 near(n.WingR.rotation.z,-2.03)
 near(n.Vane3R.rotation.z,-.29)
 near(n.WingL.rotation.z,0)
 near(n.ShoulderR.rotation.y,.42)
 near(n.ShoulderL.rotation.y,0)
 edit.resetOne('ArmR')
 edit.resetOne('ShieldTop')
 r.reset();edit.apply(r)
 near(n.Head.rotation.z,.12)
 near(n.ShieldTop.position.y,.34)
 near(n.ShoulderR.rotation.y,0)
 assert.equal(o.explode,.43)
 edit.reset();r.reset();edit.apply(r)
 assert.equal(o.explode,0)
 assert.equal(edit.active(),false)
 near(n.Head.rotation.z,0)
 near(n.ShieldBottom.position.y,0)
})

test('changing Kit actions preserves separation while clearing manual overrides',()=>{
 const {ctx,o}=fixture('destiny')
 const edit=poseRig(ctx)
 edit.rotate('Head',1,.7)
 edit.curl('R',-.4)
 edit.deploy('WingR',.3)
 o.explode=.82
 edit.reset({keepSplit:true})
 assert.equal(o.explode,.82)
 assert.equal(o.edits.size+edit.grip.size+edit.travel.size,0)
 assert.equal(edit.active(),true)
 edit.reset()
 assert.equal(o.explode,0)
 assert.equal(edit.active(),false)
})

test('seeking across a draw blends both edited owners from the same scored frame',()=>{
 const {ctx,r,n}=fixture('destiny')
 n.Unit.add(n.Torso)
 n.Torso.add(n.Pack,n.ArmR)
 n.Pack.add(n.Sword)
 n.ArmR.add(n.HandR)
 n.HandR.add(n.PalmFrameR)
 const edit=poseRig(ctx)
 edit.rotate('ArmR',2,Math.PI/3)
 edit.rotate('Pack',2,-Math.PI/6)
 const clip={id:'arondight',duration:7.8,type:'attack'}
 function sample(t){
  r.reset()
  n.Sword.position.set(1,0,0)
  edit.apply(r,clip,t)
  return [n.Sword.getWorldPosition(new Vector3()),n.Sword.getWorldQuaternion(new Quaternion())]
 }
 const held=sample(2.112),stored=sample(1.2),mid=(1.732+1.987)/2
 near(held[0].y,Math.sin(Math.PI/3))
 near(stored[0].y,-.5)
 for(const t of [clip.duration-mid,mid,clip.duration-mid]){
  const [point,turn]=sample(t)
  near(point.distanceTo(stored[0].clone().lerp(held[0],.5)),0)
  near(turn.angleTo(stored[1].clone().slerp(held[1],.5)),0)
 }
})

test('digit trims survive hand presets and only the selected hand returns to automatic',()=>{
 const {ctx,r,n}=fixture('destiny')
 const edit=poseRig(ctx)
 edit.curl('L',-1)
 edit.curl('R',1)
 edit.rotate('Knuckle0L',0,-.18)
 edit.apply(r)
 near(n.Knuckle0L.rotation.x,1.42-.18)
 near(n.Tip3L.rotation.x,1.25)
 near(n.Knuckle0R.rotation.x,-.12)
 edit.resetOne('HandL')
 r.reset();edit.apply(r)
 near(n.Knuckle0L.rotation.x,-.18)
 near(n.Tip3L.rotation.x,0)
 near(n.Knuckle0R.rotation.x,-.12)
})

test('a hip tray clears the door before it opens and each pod extends along its own axis',()=>{
 const {ctx,r,n}=fixture('legend')
 n.Pod0.quaternion.setFromAxisAngle(new Vector3(0,1,0),Math.PI/2)
 const edit=poseRig(ctx)
 edit.deploy('BayL',.5)
 edit.deploy('Pod0',1)
 edit.apply(r)
 near(n.BayL.rotation.x,0)
 near(n.SocketL.quaternion.angleTo(new Quaternion()),.6634,.003)
 near(n.Pod0.position.x,.97)
 near(n.Pod1.position.x,0)
 edit.deploy('BayL',1)
 r.reset();edit.apply(r)
 near(n.BayL.rotation.x,-1.39)
 near(n.BayR.rotation.x,0)
})

test('the front skirt settles before the rear panel takes up a backwards hip offset',()=>{
 const {ctx,r,n}=fixture('destiny')
 const edit=poseRig(ctx)
 r.rot('HipL',-.3)
 r.rot('SkirtFrontL',-.264)
 edit.rotate('HipL',0,.5)
 edit.apply(r)
 near(n.SkirtFrontL.rotation.x,0)
 near(n.SkirtRearL.rotation.x,.148)
})

test('compound weapon controls stage the barrel, blade and guards while allowing a local override',()=>{
 const {ctx,r,n}=fixture('destiny')
 const edit=poseRig(ctx)
 edit.deploy('Cannon',.4)
 edit.deploy('Sword',.5)
 edit.deploy('Rifle',1)
 edit.apply(r)
 near(n.CannonGrip.rotation.y,Math.PI/2)
 near(n.CannonFold.rotation.x,0)
 near(n.SwordFold.rotation.x,Math.PI/2)
 near(n.SwordGuardFront.rotation.x,0)
 near(n.Foregrip.rotation.x,-Math.PI/2)
 near(n.Scope.rotation.z,Math.PI/2)
 edit.deploy('SwordGuardFront',.25)
 edit.deploy('Sword',1)
 r.reset();edit.apply(r)
 near(n.SwordGuardFront.rotation.x,Math.PI/8)
 near(n.SwordGuardRear.rotation.x,-Math.PI/2)
})

test('reset reads the automatic slider from the next scored frame and keeps the same control',()=>{
 const {ctx,r}=fixture('destiny')
 const elements=[]
 const doc={createElement(tag){
  const node={tag,ownerDocument:doc,isConnected:true,append(){},replaceChildren(){},setAttribute(){}}
  elements.push(node)
  return node
 }}
 let dirty=false
 ctx.redraw=()=>{dirty=true}
 const editor=poseEditor(ctx)
 const frame=()=>{
  assert.ok(dirty)
  dirty=false
  r.reset()
  r.move('ShieldTop',0,.34*.2)
  editor.apply(r)
 }
 editor.focus('N','L','ShieldTop')
 editor.panel(doc.createElement('section'),'joints')
 const slider=elements.find(el=>el.id==='pose-travel')
 const drive=elements.filter(el=>el.tag==='button'&&el.textContent==='Auto').at(-1)
 for(const key of ['Auto','Reset joint','Reset all']){
  slider.value=73
  slider.oninput()
  frame()
  near(r.n.ShieldTop.position.y,.34*.73)
  const button=key==='Auto'?drive:elements.find(el=>el.textContent===key)
  button.onclick()
  frame()
  near(r.n.ShieldTop.position.y,.34*.2)
  assert.equal(+slider.value,20)
 }
})
