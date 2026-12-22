import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Matrix4,Vector3} from 'three'
import {units,fixture} from './lens-fixture.mjs'
import {kitShot,kitModes} from './kit-catalog.js'
import curves from './lens.json' with {type:'json'}

test('look-ahead has finite monotone times and positive spans',()=>{
 assert.deepEqual(Object.keys(curves).sort(),[...units].sort())
 for(const set of Object.values(curves))for(const [key,values] of Object.entries(set)){
  assert.match(key,/^(?:\*|[A-O][LR]?)\/[a-z][a-zA-Z0-9]+$/)
  assert.ok(values.length>=10&&values.length%5===0)
  assert.equal(values[0],0)
  for(let i=0;i<values.length;i+=5){
   const [frame,l,r,b,t]=values.slice(i,i+5)
   assert.ok(!i||frame>values[i-5])
   assert.ok(l+r>0&&b+t>0&&[frame,l,r,b,t].every(Number.isSafeInteger))
  }
 }
})

// Independent vertex projection. Only the actually drawn index ranges count.
function verify({model,camera},{l,r,t,b}){
 camera.updateMatrixWorld(true)
 const pv=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
 const m=new Matrix4(),p=new Vector3(),box=new Box3()
 model.traverseVisible(mesh=>{
  if(!mesh.isMesh||!mesh.userData.plate)return
  const {attributes:{position},index,drawRange}=mesh.geometry
  m.multiplyMatrices(pv,mesh.matrixWorld)
  const end=Math.min(index?.count??position.count,drawRange.start+drawRange.count)
  for(let i=drawRange.start;i<end;i++){
   p.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(m)
   box.expandByPoint(p)
  }
 })
 assert.ok(!box.isEmpty())
 const {min,max}=box
 assert.ok(min.x>2*l-1&&max.x<1-2*r&&min.y>2*b-1&&max.y<1-2*t&&min.z>-1&&max.z<1,JSON.stringify(box))
}
const regressions={
 destiny:['arondight','M','sword'],
 'infinite-justice':['sweep','N','guard'],
 legend:['staff','O','spikes']
}
for(const unit of units)test(unit+' keeps Pilot swings and rewound Kit mounts in frame',{skip:!process.env.TRIO_MODELS},async()=>{
 const f=await fixture(unit)
 const {camera,controls,o,app,byId,actions,pose}=f
 const [attack,plate,id]=regressions[unit]
 const idle=byId('idle'),clip=byId(attack),state=byId(id)
 const config=kitShot(unit,plate)
 assert.ok(kitModes(unit,plate,config.side,actions).includes(state))
 for(const [w,h] of [[390,844],[844,390],[1440,900]]){
  const rect=w===390?{l:0,r:0,t:.13,b:.28}:{l:.18,r:0,t:.05,b:.17}
  camera.aspect=w/h
  app.layout(rect)
  Object.assign(o,{pilot:true,solid:null,plates:null,kitPlate:null,kitJoints:null,side:'',armOnly:false,explode:0})
  pose(idle,0);app.view(.28,.105,h<430?1.035:1.11)
  let last=0
  for(let j=0;j<=Math.ceil(clip.duration*60);j++){
   const time=Math.min(j/60,clip.duration)
   pose(clip,time)
   app.draw(clip,time,1/60)
   if(last)assert.ok(Math.abs(Math.log(camera.zoom/last))<.055,attack+' frame '+j)
   last=camera.zoom
  }
  pose(clip,clip.hero);app.draw(clip,clip.hero,1/60)
  verify(f,rect)
  Object.assign(o,config,{pilot:null,kitPlate:plate})
  pose(state,state.hero);app.view(config.yaw,config.pitch)
  for(const time of [0,state.hero*.5,state.hero,state.duration,0]){
   pose(state,time)
   app.draw(state,time,1/60)
   verify(f,rect)
  }
  o.explode=.48
  pose(state,0);app.reframe();app.draw(state,0,0);verify(f,rect)
  const zoom=camera.zoom
  camera.position.lerp(controls.target,.25)
  app.draw(state,0,1/60)
  assert.equal(camera.zoom,zoom,'manual dolly')
  o.explode=0
 }
})
