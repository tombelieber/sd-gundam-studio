import {Quaternion} from 'three'
import {fingers} from './actions-gestures-hands.js'
import {poseCatalog} from './pose-catalog.js'
import {mechanisms} from './pose-mechanisms.js'
import {poseMounts} from './pose-mounts.js'
import {freeUnits} from './pack-controls.js'

const sides=['L','R']
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))

export function poseRig({unit,app,o,params,tr}){
 const n=app.r.n,edits=o.edits,travel=new Map(),grip=new Map()
 const joints=new Set(),digits={L:[],R:[]}
 const controls=mechanisms(unit,n,tr,params?.get('view')==='Wings')
 const mounts=poseMounts(unit,n,edits,travel)
 const turn=new Quaternion()
 const free=unit==='legend'&&n.Pod0?freeUnits(n):null
 const launches=['Unit','Torso','Pack','DiscL','DiscR','SocketL','SocketR','BayL','BayR']
 const touched=key=>edits.has(key)||travel.has(key)
 for(const group of poseCatalog(unit))for(const row of group.rows){
  for(const key of [row.name,row.right]){
   if(!key||!n[key])continue
   joints.add(key)
   if(row.plates==='F'&&!/^(Hand|Palm)/.test(key)){
    const node=n[key],bind=node.quaternion.clone()
    if(node.userData.gripQuat)bind.fromArray(node.userData.gripQuat)
    digits[key.at(-1)].push({node,bind})
   }
  }
 }
 function rotate(key,axis,radians){
  if(!joints.has(key)||![0,1,2].includes(axis)||!Number.isFinite(radians))return
  const angles=edits.get(key)||[0,0,0]
  angles[axis]=clamp(radians,-Math.PI,Math.PI)
  if(angles.some(Boolean))edits.set(key,angles)
  else edits.delete(key)
 }
 function deploy(key,k){
  if(k===null)travel.delete(key)
  else if(controls.has(key)&&Number.isFinite(k))travel.set(key,clamp(k,0,1))
 }
 function curl(side,k){
  if(k===null)grip.delete(side)
  else if(sides.includes(side)&&Number.isFinite(k))grip.set(side,clamp(k,-1,1))
 }
 function resetOne(key){
  edits.delete(key);travel.delete(key)
  if(/^(Hand|Palm)/.test(key))grip.delete(key.at(-1))
 }
 function reset({keepSplit=false}={}){
  edits.clear();grip.clear();travel.clear()
  if(!keepSplit)o.explode=0
 }
 function active(){return !!(edits.size||grip.size||travel.size||o.explode)}

 function apply(r,clip,t){
  if(!edits.size&&!grip.size&&!travel.size)return
  const moved=mounts.capture(clip,t)
  const released=free&&launches.some(touched)
  if(released)free.capture()
  // A group drive sets its children first. Any individual setting wins,
  // regardless of the order in which the user moved the controls.
  for(const [key,k] of travel){
   const control=controls.get(key)
   if(control.group)control.apply(r,k)
  }
  for(const [key,k] of travel){
   const control=controls.get(key)
   if(!control.group&&!(released&&key.startsWith('Pod')))control.apply(r,k)
  }
  for(const [side,k] of grip){
   for(const {node,bind} of digits[side]){
    node.quaternion.copy(bind)
    if(unit==='legend'&&k){
     const pose=k<0?node.userData.openQuat:node.userData.fistQuat
     if(Math.abs(k)===1)node.quaternion.fromArray(pose)
     else node.quaternion.slerp(turn.fromArray(pose),Math.abs(k))
    }
   }
   // Zero is the actual weapon grip. Either half of the dial starts
   // there and uses the same digit choreography as the gesture clips.
   if(unit!=='legend')fingers(r,unit,side,Math.abs(k),k<0?1:0,1)
  }
  for(const side of sides){
   const arm='Arm'+side,angles=edits.get(arm)
   if(angles){
    // The shoulder armor is a sibling on the same bearing, with its own
    // mount angle. Retain that offset before adding independent trim.
    const q=n[arm].quaternion
    turn.copy(q).invert()
    r.rot(arm,...angles)
    n['Shoulder'+side].quaternion.premultiply(turn.premultiply(q))
   }
   const hip=edits.get('Hip'+side)
   if(hip){
    // Unload the raised flap before lifting the opposite flap. Keep the
    // action's existing offset when the thigh crosses the neutral stop.
    const start=n['Hip'+side].rotation.x+(unit==='infinite-justice'?.11:0)
    const end=start+hip[0]
    const front=Math.min(0,end)-Math.min(0,start)
    if(unit==='destiny'){
     r.rot('SkirtFront'+side,front*.88)
     r.rot('SkirtRear'+side,(Math.max(0,end)-Math.max(0,start))*.74)
    }else r.rot('Skirt'+side,front*.78)
   }
   if(unit==='destiny'&&edits.has('Foot'+side))r.rot('Cuff'+side,.5*edits.get('Foot'+side)[0])
  }
  for(const [key,angles] of edits){
   if(released&&key.startsWith('Pod'))continue
   if(joints.has(key)&&key!=='ArmL'&&key!=='ArmR')r.rot(key,...angles)
  }
  if(unit==='infinite-justice'&&edits.has('Shield'))r.place('Guard','Shield',0,.32,.19,0,0,0)
  if(moved)mounts.carry()
  if(released){
   free.restore()
   for(const [key,k] of travel)if(key.startsWith('Pod'))controls.get(key).apply(r,k)
   for(const [key,angles] of edits)if(key.startsWith('Pod')&&joints.has(key))r.rot(key,...angles)
  }
 }
 return {apply,resetOne,reset,active,rotate,deploy,curl,grip,travel,controls}
}
