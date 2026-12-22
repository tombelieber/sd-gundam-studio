import {Quaternion,Vector3} from 'three'
import {ramp} from '../wing/score.js'

const rad=Math.PI/180
const pair=['L','R']
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))

// The angle is measured from the folded stop. On Fatum the wings swing
// towards zero, while Destiny's leaves pivot outwards in the pack plane.
export function packJoints(unit,tr){
 const hinge=(id,name,axis,limit,base=0,sign=1,paired=true,min=0)=>({
  id,name,axis,base,sign,paired,min,max:Math.round(limit/rad)
 })
 if(unit==='destiny')return [
  hinge('Wing',tr('Main wing','主翼'),'z',2.03),
  ...[.94,.68,.43,.29].map((angle,i)=>hinge('Vane'+i,tr('Wing panel','翼片')+' '+(i+1),'z',angle))
 ]
 if(unit==='infinite-justice')return [
  hinge('Wing',tr('Wing','機翼'),'y',1.4,1.4,-1),
  hinge('Nose',tr('Nose','機鼻'),'x',Math.PI,-Math.PI,1,false),
  hinge('Fin',tr('Fin','尾翼'),'x',.61,-.61,1,false),
  hinge('Cannon',tr('Cannon','炮管'),'x',0,0,1,true,-10)
 ]
 return [
  hinge('Disc',tr('Rack lift','背盤仰角'),'x',1.25),
  hinge('Socket',tr('Waist socket','腰側支架'),'z',.42,0,1,true,14)
 ]
}
function axisSign(hinge,side){
 return side==='R'&&hinge.axis!=='x'?-1:1
}
function angle(node,hinge,side){
 const value=node.rotation[hinge.axis]*axisSign(hinge,side)
 // Both +π and -π describe the closed prow.
 const a=hinge.id==='Nose'&&value>Math.PI-.001?-Math.PI:value
 const degrees=Math.round((a-hinge.base)*hinge.sign/rad)
 return degrees===0?0:degrees
}

// The released pods still have the launcher's *parent* in the GLB. Once
// clear of the guide, rotating an empty socket must leave its pod in flight.
export function freeUnits(n){
 const pods=Array.from({length:10},(_,i)=>{
  const node=n['Pod'+i]
  return {node,seat:node.position.clone(),p:new Vector3(),q:new Quaternion(),weight:0}
 })
 const inv=new Quaternion()
 function capture(){
  for(const pod of pods){
   const {node,seat,p,q}=pod
   pod.weight=ramp(node.position.distanceToSquared(seat),1,3.24)
   if(!pod.weight)continue
   node.getWorldPosition(p)
   node.getWorldQuaternion(q)
  }
 }
 function restore(){
  for(const {node,p,q,weight} of pods){
   if(!weight)continue
   const parent=node.parent
   node.position.lerp(parent.worldToLocal(p),weight)
   node.quaternion.slerp(q.premultiply(parent.getWorldQuaternion(inv).invert()),weight)
  }
 }
 return {capture,restore}
}

export function packControls(unit,r,tr){
 const joints=packJoints(unit,tr)
 const edits=new Map()
 const free=unit==='legend'?freeUnits(r.n):null
 const rail=free?r.n.Pack.position.clone():null
 let hinge=joints[0],side='',releasing=false
 function select(id,which=side){
  hinge=joints.find(j=>j.id===id)||joints[0]
  side=which
 }
 function targets(){return hinge.paired?(side?[side]:pair):['']}
 function values(){
  return targets().map(s=>{
   const key=hinge.id+s
   const edit=edits.get(key)
   return edit&&!edit.release?edit.deg:angle(r.n[key],hinge,s)
  })
 }
 function set(value,relative=false){
  const current=values()
  targets().forEach((s,i)=>{
   const deg=clamp((relative?current[i]:0)+value,hinge.min,hinge.max)
   const desired=axisSign(hinge,s)*(hinge.base+deg*rad*hinge.sign)
   edits.set(hinge.id+s,{axis:hinge.axis,desired,deg,release:0})
  })
 }
 function reset(all=true){
  for(const [key,edit] of edits){
   if(all||targets().some(s=>hinge.id+s===key)){
    if(!edit.release)edit.release=1
    releasing=true
   }
  }
 }
 function tick(dt){
  if(!releasing)return false
  releasing=false
  for(const [key,edit] of edits){
   if(!edit.release)continue
   edit.release=Math.max(0,edit.release-dt/.23)
   if(!edit.release)edits.delete(key)
   else releasing=true
  }
  return true
 }
 function apply(rig){
  if(!edits.size)return
  let support=0
  free?.capture()
  for(const [key,{axis,desired,release}] of edits){
   const k=release?ramp(release,0,1):1
   if(key==='DiscL'||key==='DiscR')support=Math.max(support,k)
   const rot=rig.n[key].rotation
   const delta=desired-rot[axis]
   rot[axis]+=Math.atan2(Math.sin(delta),Math.cos(delta))*k
  }
  if(free){
   // Share the real spine slide. Keep an already raised carriage above
   // the helmet when just one dial turns a tray back down.
   const {Pack,DiscL,DiscR}=rig.n
   const lift=ramp(Math.max(DiscL.rotation.x,DiscR.rotation.x),0,.92)
   if(support){
    const extra=Math.max(0,lift-(Pack.position.y-rail.y)/.60)*support
    Pack.position.y+=.60*extra;Pack.position.z-=.48*extra
   }
   free.restore()
  }
 }
 return {select,values,set,reset,tick,apply,active:()=>edits.size>0,
  get hinge(){return hinge},get side(){return side}}
}
